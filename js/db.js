/**
 * BitChord Pulse - In-Browser Database Engine (IndexedDB)
 * High-Water Mark Incremental Synchronization & Storage Manager.
 */

import {
  smartTokenizeArtists,
  cleanTrackTitle,
  getCanonicalSongKey,
  inferAlbum,
  reconcileUnindexedTime,
  parseBitChordSettings
} from "./sanitizer.js";

const DB_NAME = "BitChordPulseDB";
const DB_VERSION = 1;

export class PulseDB {
  constructor() {
    this.db = null;
  }

  /**
   * Initializes the IndexedDB instance
   */
  async init() {
    if (this.db) return this.db;

    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = event => {
        const db = event.target.result;

        // Metadata & settings store
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "key" });
        }

        // Sync history log
        if (!db.objectStoreNames.contains("syncHistory")) {
          const syncStore = db.createObjectStore("syncHistory", {
            keyPath: "syncId",
            autoIncrement: true
          });
          syncStore.createIndex("uploadedAt", "uploadedAt", { unique: false });
        }

        // Consolidated master tracks
        if (!db.objectStoreNames.contains("tracks")) {
          const trackStore = db.createObjectStore("tracks", { keyPath: "id" });
          trackStore.createIndex("primaryArtist", "primaryArtist", { unique: false });
          trackStore.createIndex("canonicalKey", "canonicalKey", { unique: false });
        }

        // Monthly listening buckets
        if (!db.objectStoreNames.contains("monthly")) {
          const monthStore = db.createObjectStore("monthly", { keyPath: "compositeKey" });
          monthStore.createIndex("month", "month", { unique: false });
          monthStore.createIndex("trackId", "trackId", { unique: false });
        }

        // Hourly activity ledger
        if (!db.objectStoreNames.contains("hourlyLedger")) {
          const hourlyStore = db.createObjectStore("hourlyLedger", {
            keyPath: "id",
            autoIncrement: true
          });
          hourlyStore.createIndex("timestamp", "timestamp", { unique: false });
        }

        // Art and media cache
        if (!db.objectStoreNames.contains("artCache")) {
          db.createObjectStore("artCache", { keyPath: "trackId" });
        }

        // Artist portraits cache
        if (!db.objectStoreNames.contains("artistPortraitsCache")) {
          db.createObjectStore("artistPortraitsCache", { keyPath: "artistName" });
        }

        // Search history ledger
        if (!db.objectStoreNames.contains("searchHistory")) {
          db.createObjectStore("searchHistory", { keyPath: "key" });
        }
      };

      request.onsuccess = event => {
        this.db = event.target.result;
        resolve(this.db);
      };

      request.onerror = event => {
        console.error("IndexedDB open error:", event.target.error);
        reject(event.target.error);
      };
    });
  }

  /**
   * Helper to perform a transaction
   */
  _transaction(storeNames, mode = "readonly") {
    return this.db.transaction(storeNames, mode);
  }

  /**
   * Reads all records from an object store
   */
  async getAll(storeName) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this._transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Gets a single value by key
   */
  async get(storeName, key) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this._transaction(storeName, "readonly");
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Puts a value into an object store
   */
  async put(storeName, value) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this._transaction(storeName, "readwrite");
      const store = tx.objectStore(storeName);
      const req = store.put(value);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  /**
   * Reads full master state for analytical computation
   */
  async getMasterState() {
    await this.init();
    const [
      metaList,
      syncHistory,
      tracks,
      monthly,
      hourlyLedger,
      artCache,
      artistPortraits,
      searchHistory
    ] = await Promise.all([
      this.getAll("meta"),
      this.getAll("syncHistory"),
      this.getAll("tracks"),
      this.getAll("monthly"),
      this.getAll("hourlyLedger"),
      this.getAll("artCache"),
      this.getAll("artistPortraitsCache"),
      this.getAll("searchHistory")
    ]);

    const metaMap = {};
    metaList.forEach(m => {
      metaMap[m.key] = m.value;
    });

    const artMap = {};
    artCache.forEach(a => {
      artMap[a.trackId] = a;
    });

    const portraitMap = {};
    artistPortraits.forEach(p => {
      portraitMap[p.artistName] = p.portraitUrl;
    });

    return {
      watermark: metaMap.lastSyncedWatermark || null,
      dayLedger: metaMap.dayLedger || {},
      monthLedger: metaMap.monthLedger || {},
      settings: metaMap.settings || null,
      audiophile: metaMap.audiophile || null,
      syncHistory: syncHistory.sort((a, b) => b.uploadedAt - a.uploadedAt),
      tracks,
      monthly,
      hourlyLedger: hourlyLedger.sort((a, b) => a.timestamp - b.timestamp),
      artMap,
      portraitMap,
      searchHistory: searchHistory.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    };
  }

  /**
   * High-Water Mark Incremental Synchronization Algorithm
   * Processes a raw bitchord backup JSON, merges monthly/daily/track records,
   * calculates deltaMs, deltaPlays, updates hourly activity ledger,
   * deduplicates search history, and updates watermark.
   */
  async syncBackup(rawJsonInput, fileName = "bitchord-backup.json") {
    await this.init();

    let raw;
    if (typeof rawJsonInput === "string") {
      raw = JSON.parse(rawJsonInput);
    } else {
      raw = rawJsonInput;
    }

    if (!raw || typeof raw !== "object") {
      throw new Error("Invalid backup JSON: file is empty or malformed.");
    }

    // Route MuStats master snapshots cleanly instead of failing on missing 'listening'
    if (!Array.isArray(raw.listening) && Array.isArray(raw.tracks)) {
      return this.restoreMasterSnapshot(raw, fileName);
    }

    if (!Array.isArray(raw.listening)) {
      throw new Error("Invalid BitChord backup JSON: missing 'listening' array.");
    }

    const exportedAt = raw.exportedAt || new Date().toISOString();
    const parsedSettings = parseBitChordSettings(raw.settings);

    // Read existing state for comparison
    const existingMeta = await this.get("meta", "lastSyncedWatermark");
    const existingWatermark = existingMeta ? existingMeta.value : null;

    const existingDayLedgerMeta = await this.get("meta", "dayLedger");
    const existingMonthLedgerMeta = await this.get("meta", "monthLedger");
    const dayLedger = existingDayLedgerMeta && existingDayLedgerMeta.value ? { ...existingDayLedgerMeta.value } : {};
    const monthLedger = existingMonthLedgerMeta && existingMonthLedgerMeta.value ? { ...existingMonthLedgerMeta.value } : {};

    // Calculate baseline before sync
    const prevDayLedger = existingDayLedgerMeta && existingDayLedgerMeta.value ? existingDayLedgerMeta.value : {};
    const previousAuthoritativeTotalMs = Object.values(prevDayLedger).reduce((sum, d) => sum + (Number(d.ms) || 0), 0);
    const previousAuthoritativePlays = Object.values(prevDayLedger).reduce((sum, d) => sum + (Number(d.plays) || 0), 0);

    const [existingTracksArr, existingMonthlyArr] = await Promise.all([
      this.getAll("tracks"),
      this.getAll("monthly")
    ]);

    const tracksMap = new Map();
    existingTracksArr.forEach(t => tracksMap.set(t.id, t));

    const monthlyMap = new Map();
    existingMonthlyArr.forEach(m => monthlyMap.set(m.compositeKey, m));

    let deltaMsAdded = 0;
    let deltaPlaysAdded = 0;
    let newTracksCount = 0;
    const newHourlyEntries = [];
    const deletedMonthlyKeys = [];

    // Pre-scan authoritative BitChord dates so any overlapping YT Music/external entries on those dates are stripped
    const incomingBitChordDates = new Set();
    for (const mb of raw.listening) {
      if (!mb || !mb.month) continue;
      if (mb.trackDays && typeof mb.trackDays === "object") {
        for (const [dStr, td] of Object.entries(mb.trackDays)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(dStr) && (Number(td?.ms) > 0 || Number(td?.plays) > 0)) {
            incomingBitChordDates.add(dStr);
          }
        }
      }
      if (mb.days && typeof mb.days === "object") {
        for (const [dayNum, msVal] of Object.entries(mb.days)) {
          const fullDate = `${mb.month}-${String(dayNum).padStart(2, "0")}`;
          if (/^\d{4}-\d{2}-\d{2}$/.test(fullDate) && Number(msVal) > 0) {
            incomingBitChordDates.add(fullDate);
          }
        }
      }
    }

    if (incomingBitChordDates.size > 0) {
      // Strip overlapping BitChord dates from non-BitChord (YT Music / Spotify / Apple) monthly records
      for (const [k, mRec] of Array.from(monthlyMap.entries())) {
        if (!mRec.source || mRec.source === "bitchord") continue;
        let removedMs = 0;
        let removedPlays = 0;
        const daysObj = { ...(mRec.days || {}) };
        for (const dStr of Object.keys(daysObj)) {
          if (incomingBitChordDates.has(dStr)) {
            removedMs += Number(daysObj[dStr]?.ms) || 0;
            removedPlays += Number(daysObj[dStr]?.plays) || 0;
            delete daysObj[dStr];
          }
        }
        if (removedMs > 0 || removedPlays > 0) {
          mRec.ms = Math.max(0, (Number(mRec.ms) || 0) - removedMs);
          mRec.plays = Math.max(0, (Number(mRec.plays) || 0) - removedPlays);
          mRec.days = daysObj;
          if (mRec.ms <= 0 && mRec.plays <= 0 && Object.keys(daysObj).length === 0) {
            monthlyMap.delete(k);
            deletedMonthlyKeys.push(k);
          } else {
            monthlyMap.set(k, mRec);
          }
        }
      }

      // Reset overlapping dayLedger dates that previously belonged to non-BitChord sources
      for (const dStr of incomingBitChordDates) {
        if (dayLedger[dStr] && dayLedger[dStr].source && dayLedger[dStr].source !== "bitchord") {
          delete dayLedger[dStr];
        }
      }
    }

    // Process every monthly bucket
    for (const monthBucket of raw.listening) {
      const month = monthBucket.month; // e.g. "2026-10"
      if (!month) continue;

      // Extract authoritative day totals from trackDays (exact ms and plays)
      if (monthBucket.trackDays && typeof monthBucket.trackDays === "object") {
        for (const [dateStr, td] of Object.entries(monthBucket.trackDays)) {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
          if (!dayLedger[dateStr]) dayLedger[dateStr] = { ms: 0, plays: 0, source: "bitchord" };
          dayLedger[dateStr].ms = Math.max(dayLedger[dateStr].ms, Number(td.ms) || 0);
          dayLedger[dateStr].plays = Math.max(dayLedger[dateStr].plays, Number(td.plays) || 0);
          dayLedger[dateStr].source = "bitchord";
        }
      }

      // Extract authoritative day-of-month totals from days (exact ms)
      if (monthBucket.days && typeof monthBucket.days === "object") {
        for (const [dayNum, msVal] of Object.entries(monthBucket.days)) {
          const fullDate = `${month}-${String(dayNum).padStart(2, "0")}`;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(fullDate)) continue;
          const numMs = Number(msVal) || 0;
          if (!dayLedger[fullDate]) dayLedger[fullDate] = { ms: 0, plays: 0, source: "bitchord" };
          dayLedger[fullDate].ms = Math.max(dayLedger[fullDate].ms, numMs);
          dayLedger[fullDate].source = "bitchord";
          if (dayLedger[fullDate].plays === 0 && numMs > 0) {
            dayLedger[fullDate].plays = Math.max(1, Math.round(numMs / 210000));
          }
        }
      }

      // Purge any non-standard date keys
      for (const k of Object.keys(dayLedger)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) delete dayLedger[k];
      }

      // Extract official month totals and 24-hr circadian curve
      let monthDaysSum = 0;
      if (monthBucket.days) {
        for (const val of Object.values(monthBucket.days)) {
          monthDaysSum += Number(val) || 0;
        }
      }
      const hoursArr = Array.isArray(monthBucket.hours) && monthBucket.hours.length === 24
        ? monthBucket.hours.map(Number)
        : null;

      if (!monthLedger[month]) {
        monthLedger[month] = { month, ms: 0, plays: 0, hours: hoursArr, source: "bitchord" };
      }
      monthLedger[month].ms = Math.max(monthLedger[month].ms, monthDaysSum);
      monthLedger[month].source = "bitchord";
      if (hoursArr) {
        monthLedger[month].hours = hoursArr;
      }

      if (!Array.isArray(monthBucket.tracks)) continue;

      for (const rawTrack of monthBucket.tracks) {
        if (!rawTrack.id) continue;
        const trackId = rawTrack.id;
        const compositeKey = `${month}__${trackId}`;
        const existingMonthly = monthlyMap.get(compositeKey);

        const newMs = Number(rawTrack.ms) || 0;
        const newPlays = Number(rawTrack.plays) || 0;
        const newLast = Number(rawTrack.last) || 0;

        const oldMs = existingMonthly ? (Number(existingMonthly.ms) || 0) : 0;
        const oldPlays = existingMonthly ? (Number(existingMonthly.plays) || 0) : 0;
        const oldLast = existingMonthly ? (Number(existingMonthly.last) || 0) : 0;

        const trackDeltaMs = Math.max(0, newMs - oldMs);
        const trackDeltaPlays = Math.max(0, newPlays - oldPlays);

        deltaMsAdded += trackDeltaMs;
        deltaPlaysAdded += trackDeltaPlays;

        // Check if track played since last sync
        if (newLast > oldLast && newLast > 0) {
          newHourlyEntries.push({
            trackId,
            timestamp: newLast,
            deltaMs: trackDeltaMs,
            deltaPlays: trackDeltaPlays,
            month
          });
        }

        // Merge daily records for this month
        const mergedDays = existingMonthly ? { ...(existingMonthly.days || {}) } : {};
        if (rawTrack.days && typeof rawTrack.days === "object") {
          for (const [dateStr, dayObj] of Object.entries(rawTrack.days)) {
            const existingDay = mergedDays[dateStr];
            const dMs = Number(dayObj.ms) || 0;
            const dPlays = Number(dayObj.plays) || 0;
            mergedDays[dateStr] = {
              ms: Math.max(existingDay ? existingDay.ms : 0, dMs),
              plays: Math.max(existingDay ? existingDay.plays : 0, dPlays)
            };
          }
        }

        const updatedMonthly = {
          compositeKey,
          month,
          trackId,
          source: "bitchord",
          ms: Math.max(oldMs, newMs),
          plays: Math.max(oldPlays, newPlays),
          last: Math.max(oldLast, newLast),
          days: mergedDays
        };
        monthlyMap.set(compositeKey, updatedMonthly);

        // Check track in master tracks map
        let masterTrack = tracksMap.get(trackId);
        if (!masterTrack) {
          newTracksCount++;
          const tokenized = smartTokenizeArtists(rawTrack.artist);
          const cleanTitle = cleanTrackTitle(rawTrack.title);
          const album = inferAlbum(rawTrack);

          masterTrack = {
            id: trackId,
            title: rawTrack.title || "Unknown Title",
            cleanTitle,
            artist: rawTrack.artist || "Unknown Artist",
            primaryArtist: tokenized.primaryArtist,
            artists: tokenized.allArtists,
            album,
            albumId: rawTrack.albumId || null,
            artistId: rawTrack.artistId || null,
            art: rawTrack.art || null,
            canonicalKey: getCanonicalSongKey(rawTrack.title, tokenized.primaryArtist),
            last: newLast,
            firstSeenMonth: month
          };
          tracksMap.set(trackId, masterTrack);
        } else {
          // Upgrade metadata if richer
          if (!masterTrack.albumId && rawTrack.albumId) masterTrack.albumId = rawTrack.albumId;
          if (!masterTrack.artistId && rawTrack.artistId) masterTrack.artistId = rawTrack.artistId;
          if (
            (!masterTrack.art || masterTrack.art.startsWith("file://")) &&
            rawTrack.art &&
            !rawTrack.art.startsWith("file://")
          ) {
            masterTrack.art = rawTrack.art;
          }
          if (newLast > masterTrack.last) {
            masterTrack.last = newLast;
          }
        }
      }
    }

    // Recalculate all-time cumulative ms, plays, and unified days for each master track
    const allMonthlyRecords = Array.from(monthlyMap.values());
    for (const [trackId, masterTrack] of tracksMap.entries()) {
      const trackMonthlyRecords = allMonthlyRecords.filter(m => m.trackId === trackId);
      let totalMs = 0;
      let totalPlays = 0;
      let maxLast = 0;
      const combinedDays = {};

      trackMonthlyRecords.forEach(m => {
        totalMs += m.ms || 0;
        totalPlays += m.plays || 0;
        if ((m.last || 0) > maxLast) maxLast = m.last;
        if (m.days) {
          for (const [dateStr, dayObj] of Object.entries(m.days)) {
            const existing = combinedDays[dateStr];
            combinedDays[dateStr] = {
              ms: Math.max(existing ? existing.ms : 0, dayObj.ms || 0),
              plays: Math.max(existing ? existing.plays : 0, dayObj.plays || 0)
            };
          }
        }
      });

      masterTrack.ms = totalMs;
      masterTrack.plays = totalPlays;
      masterTrack.last = maxLast;
      masterTrack.days = combinedDays;

      // Reconcile unindexed time
      const reconciliation = reconcileUnindexedTime(masterTrack);
      masterTrack.unindexedMs = reconciliation.unindexedMs;
    }

    // Persist all data in an atomic transaction
    const tx = this._transaction(
      ["meta", "syncHistory", "tracks", "monthly", "hourlyLedger", "searchHistory"],
      "readwrite"
    );

    const metaStore = tx.objectStore("meta");
    const syncStore = tx.objectStore("syncHistory");
    const tracksStore = tx.objectStore("tracks");
    const monthlyStore = tx.objectStore("monthly");
    const hourlyStore = tx.objectStore("hourlyLedger");
    const searchStore = tx.objectStore("searchHistory");

    // Write tracks
    for (const track of tracksMap.values()) {
      tracksStore.put(track);
    }

    // Delete emptied external monthly records replaced by authoritative BitChord dates
    for (const delKey of deletedMonthlyKeys) {
      monthlyStore.delete(delKey);
    }

    // Write monthly records
    for (const mRec of monthlyMap.values()) {
      monthlyStore.put(mRec);
    }

    // Write hourly ledger
    for (const hEntry of newHourlyEntries) {
      hourlyStore.add(hEntry);
    }

    // Merge search history
    for (const item of parsedSettings.searchHistory) {
      const key = `${item.id || item.title}__${item.timestamp || "0"}`;
      searchStore.put({ key, ...item });
    }

    // Determine watermark progression
    let latestWatermark = exportedAt;
    if (existingWatermark && existingWatermark > exportedAt) {
      latestWatermark = existingWatermark;
    }

    // Save meta
    metaStore.put({ key: "lastSyncedWatermark", value: latestWatermark });
    metaStore.put({ key: "settings", value: parsedSettings });
    metaStore.put({ key: "audiophile", value: parsedSettings.audiophile });
    metaStore.put({ key: "dayLedger", value: dayLedger });
    metaStore.put({ key: "monthLedger", value: monthLedger });

    // Calculate total hours and plays from master tracks (matching official BitChord app: 5,832 mins / 97.2h)
    const authoritativeTotalMs = Array.from(tracksMap.values()).reduce((sum, t) => sum + (Number(t.ms) || 0), 0);
    const authoritativeTotalPlays = Array.from(tracksMap.values()).reduce((sum, t) => sum + (Number(t.plays) || 0), 0);

    const prevTrackTotalMs = existingTracksArr.reduce((sum, t) => sum + (Number(t.ms) || 0), 0);
    const prevTrackTotalPlays = existingTracksArr.reduce((sum, t) => sum + (Number(t.plays) || 0), 0);

    const effectiveDeltaMs = Math.max(0, authoritativeTotalMs - prevTrackTotalMs);
    const effectiveDeltaPlays = Math.max(0, authoritativeTotalPlays - prevTrackTotalPlays);

    // Sync History log entry
    const syncLogEntry = {
      fileName,
      exportedAt,
      uploadedAt: Date.now(),
      deltaMsAdded: effectiveDeltaMs,
      deltaPlaysAdded: effectiveDeltaPlays,
      newTracksCount,
      totalTracks: tracksMap.size,
      totalHours: (authoritativeTotalMs / 3600000).toFixed(2)
    };
    syncStore.add(syncLogEntry);

    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    return {
      isNewWatermark: !existingWatermark || exportedAt > existingWatermark,
      oldWatermark: existingWatermark,
      newWatermark: latestWatermark,
      deltaMsAdded: effectiveDeltaMs,
      deltaPlaysAdded: effectiveDeltaPlays,
      newTracksCount,
      totalTracks: tracksMap.size,
      totalHours: syncLogEntry.totalHours,
      fileName
    };
  }

  /**
   * Caches high-definition artwork
   */
  async cacheArt(trackId, hdArt, previewUrl = null) {
    if (!trackId || !hdArt) return;
    await this.put("artCache", {
      trackId,
      hdArt,
      previewUrl,
      cachedAt: Date.now()
    });
  }

  /**
   * Caches artist portrait URL
   */
  async cacheArtistPortrait(artistName, portraitUrl, source = "auto") {
    if (!artistName || !portraitUrl) return;
    await this.put("artistPortraitsCache", {
      artistName,
      portraitUrl,
      source,
      cachedAt: Date.now()
    });
  }

  async syncYTMusicImport(conversionResult) {
    return this.syncExternalMusicImport({ source: "YouTube Music", ...conversionResult });
  }

  /**
   * Unified Incremental Additive Merge for YouTube Music, Spotify, and Apple Music exports.
   * Deduplicates strictly by deterministic eventId so re-uploads never double-count.
   */
  async syncExternalMusicImport(conversionResult) {
    await this.init();
    const events = Array.isArray(conversionResult?.events) ? conversionResult.events : [];
    const sourceLabel = conversionResult?.source || "YouTube Music";
    const fileName = conversionResult?.sourceFileName || "music-import.json";

    const [
      existingMetaWm,
      existingDayLedgerMeta,
      existingMonthLedgerMeta,
      existingImportedMeta,
      existingTracksArr,
      existingMonthlyArr
    ] = await Promise.all([
      this.get("meta", "lastSyncedWatermark"),
      this.get("meta", "dayLedger"),
      this.get("meta", "monthLedger"),
      this.get("meta", "ytmImportedEvents"),
      this.getAll("tracks"),
      this.getAll("monthly")
    ]);

    const importedSet = new Set(Array.isArray(existingImportedMeta?.value) ? existingImportedMeta.value : []);
    const dayLedger = existingDayLedgerMeta?.value ? { ...existingDayLedgerMeta.value } : {};
    const monthLedger = existingMonthLedgerMeta?.value ? { ...existingMonthLedgerMeta.value } : {};

    const tracksMap = new Map();
    const canonicalToId = new Map();
    existingTracksArr.forEach(t => {
      tracksMap.set(t.id, { ...t, days: { ...(t.days || {}) } });
      if (t.canonicalKey) canonicalToId.set(t.canonicalKey, t.id);
    });

    // Build set of dates already covered by authoritative BitChord backups to prevent doubling
    const bitchordDates = new Set();
    for (const [dKey, dVal] of Object.entries(dayLedger)) {
      if (dVal && dVal.source === "bitchord" && (Number(dVal.ms) > 0 || Number(dVal.plays) > 0)) {
        bitchordDates.add(dKey);
      }
    }
    const monthlyMap = new Map();
    existingMonthlyArr.forEach(m => {
      monthlyMap.set(m.compositeKey, { ...m, days: { ...(m.days || {}) } });
      if (!m.source || m.source === "bitchord") {
        for (const [dKey, dVal] of Object.entries(m.days || {})) {
          if ((Number(dVal?.ms) > 0) || (Number(dVal?.plays) > 0)) {
            bitchordDates.add(dKey);
          }
        }
      }
    });

    let newTracksCount = 0;
    let deltaMsAdded = 0;
    let deltaPlaysAdded = 0;
    let skippedBitChordOverlap = 0;
    let maxEventTs = 0;
    const newHourlyEntries = [];
    const touchedIds = new Set();

    for (const ev of events) {
      if (!ev?.ytmEventId || importedSet.has(ev.ytmEventId)) continue;
      importedSet.add(ev.ytmEventId);

      // Skip dates already owned by authoritative BitChord logs to avoid doubling time/plays
      if (ev.dateStr && bitchordDates.has(ev.dateStr)) {
        skippedBitChordOverlap++;
        continue;
      }

      const pCount = Math.max(1, Number(ev.playCount) || 1);
      if (ev.tsMs > maxEventTs) maxEventTs = ev.tsMs;
      deltaMsAdded += ev.durationMs;
      deltaPlaysAdded += pCount;

      const preferredId = ev.ytVideoId || ev.trackIdOverride;
      let trackId = (preferredId && tracksMap.has(preferredId))
        ? preferredId
        : (canonicalToId.get(ev.canonicalKey) || preferredId);

      let masterTrack = tracksMap.get(trackId);
      if (!masterTrack) {
        newTracksCount++;
        masterTrack = {
          id: trackId,
          ytVideoId: ev.ytVideoId || null,
          source: ev.source || sourceLabel,
          title: ev.title,
          cleanTitle: ev.cleanTitle,
          artist: ev.artist,
          primaryArtist: ev.primaryArtist,
          artists: ev.artists,
          album: inferAlbum({ title: ev.title, album: ev.album || sourceLabel }),
          art: ev.art,
          canonicalKey: ev.canonicalKey,
          last: ev.tsMs,
          firstSeenMonth: ev.monthStr,
          days: {}
        };
        tracksMap.set(trackId, masterTrack);
        if (ev.canonicalKey) canonicalToId.set(ev.canonicalKey, trackId);
      } else {
        if (!masterTrack.ytVideoId && ev.ytVideoId) masterTrack.ytVideoId = ev.ytVideoId;
        if ((!masterTrack.art || masterTrack.art.startsWith("data:")) && ev.art && !ev.art.startsWith("data:")) {
          masterTrack.art = ev.art;
        }
        if (ev.tsMs > (masterTrack.last || 0)) masterTrack.last = ev.tsMs;
      }
      touchedIds.add(trackId);

      const compositeKey = `${ev.monthStr}__${trackId}`;
      let mRec = monthlyMap.get(compositeKey);
      if (!mRec) {
        mRec = { compositeKey, month: ev.monthStr, trackId, source: ev.source || sourceLabel, ms: 0, plays: 0, last: ev.tsMs, days: {} };
      }
      mRec.ms += ev.durationMs;
      mRec.plays += pCount;
      if (ev.tsMs > (mRec.last || 0)) mRec.last = ev.tsMs;
      if (!mRec.days[ev.dateStr]) mRec.days[ev.dateStr] = { ms: 0, plays: 0 };
      mRec.days[ev.dateStr].ms += ev.durationMs;
      mRec.days[ev.dateStr].plays += pCount;
      monthlyMap.set(compositeKey, mRec);

      if (!dayLedger[ev.dateStr]) dayLedger[ev.dateStr] = { ms: 0, plays: 0, source: sourceLabel };
      dayLedger[ev.dateStr].ms += ev.durationMs;
      dayLedger[ev.dateStr].plays += pCount;
      if (!dayLedger[ev.dateStr].source) dayLedger[ev.dateStr].source = sourceLabel;

      if (!monthLedger[ev.monthStr]) {
        monthLedger[ev.monthStr] = { month: ev.monthStr, ms: 0, plays: 0, hours: new Array(24).fill(0), source: sourceLabel };
      }
      if (!Array.isArray(monthLedger[ev.monthStr].hours) || monthLedger[ev.monthStr].hours.length !== 24) {
        monthLedger[ev.monthStr].hours = new Array(24).fill(0);
      }
      monthLedger[ev.monthStr].ms += ev.durationMs;
      monthLedger[ev.monthStr].plays += pCount;
      monthLedger[ev.monthStr].hours[ev.hour] += ev.durationMs;

      newHourlyEntries.push({
        trackId,
        timestamp: ev.tsMs,
        deltaMs: ev.durationMs,
        deltaPlays: pCount,
        month: ev.monthStr
      });
    }

    const allMonthly = Array.from(monthlyMap.values());
    for (const trackId of touchedIds) {
      const masterTrack = tracksMap.get(trackId);
      const tMonths = allMonthly.filter(m => m.trackId === trackId);
      let totalMs = 0, totalPlays = 0, maxLast = 0;
      const combinedDays = {};
      tMonths.forEach(m => {
        totalMs += m.ms || 0;
        totalPlays += m.plays || 0;
        if ((m.last || 0) > maxLast) maxLast = m.last;
        if (m.days) {
          for (const [dStr, dVal] of Object.entries(m.days)) {
            const cur = combinedDays[dStr] || { ms: 0, plays: 0 };
            combinedDays[dStr] = { ms: cur.ms + (dVal.ms || 0), plays: cur.plays + (dVal.plays || 0) };
          }
        }
      });
      masterTrack.ms = totalMs;
      masterTrack.plays = totalPlays;
      masterTrack.last = maxLast;
      masterTrack.days = combinedDays;
      masterTrack.unindexedMs = reconcileUnindexedTime(masterTrack).unindexedMs;
    }

    const tx = this._transaction(["meta", "syncHistory", "tracks", "monthly", "hourlyLedger"], "readwrite");
    const metaStore = tx.objectStore("meta");
    const syncStore = tx.objectStore("syncHistory");
    const tracksStore = tx.objectStore("tracks");
    const monthlyStore = tx.objectStore("monthly");
    const hourlyStore = tx.objectStore("hourlyLedger");

    for (const trackId of touchedIds) tracksStore.put(tracksMap.get(trackId));
    for (const mRec of monthlyMap.values()) {
      if (touchedIds.has(mRec.trackId)) monthlyStore.put(mRec);
    }
    for (const hEntry of newHourlyEntries) hourlyStore.add(hEntry);

    const existingWatermark = existingMetaWm?.value || null;
    const exportedAt = maxEventTs > 0 ? new Date(maxEventTs).toISOString() : (existingWatermark || new Date().toISOString());
    const latestWatermark = (existingWatermark && existingWatermark > exportedAt) ? existingWatermark : exportedAt;

    metaStore.put({ key: "lastSyncedWatermark", value: latestWatermark });
    metaStore.put({ key: "dayLedger", value: dayLedger });
    metaStore.put({ key: "monthLedger", value: monthLedger });
    metaStore.put({ key: "ytmImportedEvents", value: Array.from(importedSet) });

    const authoritativeTotalMs = Array.from(tracksMap.values()).reduce((sum, t) => sum + (Number(t.ms) || 0), 0);
    const totalHours = (authoritativeTotalMs / 3600000).toFixed(2);
    const syncLogEntry = {
      fileName,
      source: sourceLabel,
      exportedAt,
      uploadedAt: Date.now(),
      deltaMsAdded,
      deltaPlaysAdded,
      newTracksCount,
      totalTracks: tracksMap.size,
      totalHours
    };
    syncStore.add(syncLogEntry);

    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    return {
      isNewWatermark: !existingWatermark || exportedAt > existingWatermark,
      oldWatermark: existingWatermark,
      newWatermark: latestWatermark,
      deltaMsAdded,
      deltaPlaysAdded,
      newTracksCount,
      totalTracks: tracksMap.size,
      totalHours,
      fileName,
      source: sourceLabel
    };
  }

  /**
   * Restores a MuStats master snapshot as the final authoritative local database
   * (clears local stores first so overlapping Drive/local data never doubles).
   */
  async restoreMasterSnapshot(snapshotInput, fileName = "mustats-master.json") {
    await this.init();
    const snap = typeof snapshotInput === "string" ? JSON.parse(snapshotInput) : snapshotInput;
    if (!snap || typeof snap !== "object") {
      throw new Error("Invalid master snapshot JSON.");
    }
    if (Array.isArray(snap.listening) && !Array.isArray(snap.tracks)) {
      await this.resetDatabase();
      return this.syncBackup(snap, fileName);
    }
    if (!Array.isArray(snap.tracks)) {
      throw new Error("Invalid master snapshot JSON: missing 'tracks' array.");
    }

    const storeNames = ["meta", "syncHistory", "tracks", "monthly", "hourlyLedger", "searchHistory"];
    const tx = this._transaction(storeNames, "readwrite");
    storeNames.forEach(name => tx.objectStore(name).clear());

    const tracksStore = tx.objectStore("tracks");
    for (const t of snap.tracks) {
      if (t && t.id) tracksStore.put(t);
    }

    const monthlyStore = tx.objectStore("monthly");
    for (const m of snap.monthly || []) {
      if (!m || !m.month || !m.trackId) continue;
      monthlyStore.put({ ...m, compositeKey: m.compositeKey || `${m.month}__${m.trackId}` });
    }

    const hourlyStore = tx.objectStore("hourlyLedger");
    for (const h of snap.hourlyLedger || []) {
      if (h) {
        const copy = { ...h };
        delete copy.id;
        hourlyStore.put(copy);
      }
    }

    const searchStore = tx.objectStore("searchHistory");
    for (const s of snap.searchHistory || []) {
      if (s && s.query) searchStore.put(s);
    }

    const syncStore = tx.objectStore("syncHistory");
    for (const sh of snap.syncHistory || []) {
      if (sh && sh.id) syncStore.put(sh);
    }

    const metaStore = tx.objectStore("meta");
    const watermark = snap.watermark || snap.exportedAt || new Date().toISOString();
    metaStore.put({ key: "lastSyncedWatermark", value: watermark });
    if (snap.dayLedger) metaStore.put({ key: "dayLedger", value: snap.dayLedger });
    if (snap.monthLedger) metaStore.put({ key: "monthLedger", value: snap.monthLedger });
    if (snap.audiophile) metaStore.put({ key: "audiophile", value: snap.audiophile });
    if (snap.settings) metaStore.put({ key: "settings", value: snap.settings });

    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    const totalMs = (snap.tracks || []).reduce((sum, t) => sum + (Number(t.ms) || 0), 0);
    const totalPlays = (snap.tracks || []).reduce((sum, t) => sum + (Number(t.plays) || 0), 0);
    return {
      isMasterRestore: true,
      fileName,
      watermark,
      deltaMsAdded: 0,
      deltaPlaysAdded: 0,
      newTracksCount: snap.tracks.length,
      totalMs,
      totalPlays
    };
  }

  /**
   * Exports full merged master database as JSON string
   */
  async exportMasterBackup() {
    const state = await this.getMasterState();
    const exportPayload = {
      app: "bitchord-pulse",
      exportedAt: new Date().toISOString(),
      watermark: state.watermark,
      audiophile: state.audiophile,
      settings: state.settings,
      syncHistory: state.syncHistory,
      dayLedger: state.dayLedger || {},
      monthLedger: state.monthLedger || {},
      totalTracks: state.tracks.length,
      tracks: state.tracks,
      monthly: state.monthly,
      hourlyLedger: state.hourlyLedger,
      searchHistory: state.searchHistory
    };
    return JSON.stringify(exportPayload, null, 2);
  }

  /**
   * Clears all stores in IndexedDB
   */
  async resetDatabase() {
    await this.init();
    const storeNames = [
      "meta",
      "syncHistory",
      "tracks",
      "monthly",
      "hourlyLedger",
      "artCache",
      "artistPortraitsCache",
      "searchHistory"
    ];
    const tx = this._transaction(storeNames, "readwrite");
    storeNames.forEach(name => tx.objectStore(name).clear());

    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const pulseDB = new PulseDB();

