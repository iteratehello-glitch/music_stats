/**
 * MuStats - 100% Client-Side Spotify & Apple Music Privacy Export Converters
 * - Spotify: handles Extended Streaming History (Streaming_History_Audio_*.json / endsong_*.json)
 *   AND standard Account Data (StreamingHistory_music_*.json) across multiple selected files
 * - Apple Music: handles Apple Music Play Activity.csv & Play History Daily Tracks.csv with RFC-4180 CSV
 *   parsing, column alias detection, UTC offset local-time shifting, and MANUALLY_TRACK_CHANGED skip detection
 */

import { cleanTrackTitle, getCanonicalSongKey, smartTokenizeArtists } from "./sanitizer.js";

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function quickHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeFallbackArt(title, accent = "#1DB954") {
  const ch = String(title || "M").trim().slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="18" fill="#18181b"/><circle cx="60" cy="60" r="42" fill="none" stroke="${accent}" stroke-opacity="0.45" stroke-width="3"/><text x="60" y="68" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif" font-weight="700" font-size="34">${ch}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// ============================================================================
// SPOTIFY PRIVACY EXPORT CONVERTER (Account Data + Extended Streaming History)
// ============================================================================

export async function parseAndConvertSpotifyExport(filesOrTexts, options = {}, onProgress = null) {
  const list = Array.isArray(filesOrTexts) ? filesOrTexts : [filesOrTexts];
  let allRaw = [];
  const fileNames = [];

  for (const item of list) {
    if (!item) continue;
    let text = "";
    let fName = options.fileName || "spotify-history.json";
    if (typeof item === "string") {
      text = item;
    } else {
      fName = item.name || fName;
      if (fName.toLowerCase().endsWith(".zip")) {
        throw new Error("Please unzip your Spotify data archive first and select Streaming_History_Audio_*.json or StreamingHistory_music_*.json.");
      }
      text = await item.text();
    }
    if (text.startsWith("PK\u0003\u0004")) {
      throw new Error("Please unzip your Spotify archive first and select the JSON history files inside.");
    }
    fileNames.push(fName);
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error(`Invalid Spotify JSON (${fName}): expected an array of stream objects.`);
    }
    allRaw = allRaw.concat(parsed);
  }

  const totalRaw = allRaw.length;
  const CHUNK = 2500;
  const events = [];
  const uniqueMap = new Map();
  let minTs = Infinity, maxTs = 0;

  for (let start = 0; start < totalRaw; start += CHUNK) {
    const end = Math.min(totalRaw, start + CHUNK);
    for (let i = start; i < end; i++) {
      const r = allRaw[i];
      if (!r || typeof r !== "object") continue;

      // Reject podcasts & audiobooks
      if (r.episode_name || r.podcastName || (r.spotify_episode_uri && !r.spotify_track_uri) || r.audiobook_title) continue;

      const isExtended = ("ts" in r) || ("master_metadata_track_name" in r);
      const rawTitle = isExtended ? r.master_metadata_track_name : r.trackName;
      const rawArtist = isExtended ? r.master_metadata_album_artist_name : r.artistName;
      const rawAlbum = isExtended ? r.master_metadata_album_album_name : "";
      const rawMs = Number(isExtended ? r.ms_played : r.msPlayed) || 0;

      if (!rawTitle || typeof rawTitle !== "string") continue;
      // Ignore < 3s accidental scrub/buffer blips
      if (rawMs < 3000) continue;

      let tsMs = 0;
      if (isExtended && r.ts) {
        tsMs = Date.parse(r.ts);
      } else if (r.endTime) {
        // Account Data format: "2026-07-24 18:45" (UTC/local string)
        tsMs = Date.parse(String(r.endTime).replace(" ", "T") + (String(r.endTime).length <= 16 ? ":00Z" : ""));
        if (isNaN(tsMs)) tsMs = Date.parse(r.endTime);
      }
      if (!tsMs || isNaN(tsMs)) continue;

      const artist = String(rawArtist || "Unknown Artist").trim();
      const title = String(rawTitle).trim();
      const tokenized = smartTokenizeArtists(artist);
      const cleanT = cleanTrackTitle(title);
      const canonicalKey = getCanonicalSongKey(title, tokenized.primaryArtist);

      const spotifyUri = String(r.spotify_track_uri || "");
      const spotifyId = spotifyUri.startsWith("spotify:track:") ? spotifyUri.split(":")[2] : "";
      const trackId = spotifyId ? `sp_${spotifyId}` : `sp_${quickHash(canonicalKey)}`;
      const ytmEventId = `sp_${quickHash(spotifyUri || canonicalKey)}_${tsMs}`;

      const dt = new Date(tsMs);
      const dateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const monthStr = dateStr.slice(0, 7);
      const hour = dt.getHours();
      const skipped = Boolean(r.skipped) || rawMs < 30000;

      if (tsMs < minTs) minTs = tsMs;
      if (tsMs > maxTs) maxTs = tsMs;

      const art = makeFallbackArt(title, "#1DB954");
      events.push({
        ytmEventId,
        trackIdOverride: trackId,
        source: "Spotify",
        title,
        cleanTitle: cleanT,
        artist,
        primaryArtist: tokenized.primaryArtist,
        artists: tokenized.allArtists,
        album: rawAlbum ? String(rawAlbum).trim() : "",
        canonicalKey,
        tsMs,
        dateStr,
        monthStr,
        hour,
        durationMs: rawMs,
        skipped,
        art
      });

      const prev = uniqueMap.get(canonicalKey) || { title, artist, plays: 0, ms: 0, art };
      prev.plays += 1;
      prev.ms += rawMs;
      uniqueMap.set(canonicalKey, prev);
    }

    if (typeof onProgress === "function") {
      onProgress({ pct: Math.round((end / Math.max(1, totalRaw)) * 100), processed: end, total: totalRaw });
    }
    if (end < totalRaw) await new Promise(res => setTimeout(res, 0));
  }

  const fmtMonth = (ts) => {
    const d = new Date(ts);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };

  return {
    source: "Spotify",
    sourceFileName: fileNames.length > 1 ? `${fileNames[0]} (+${fileNames.length - 1})` : (fileNames[0] || "StreamingHistory.json"),
    totalRaw,
    filteredOutCount: Math.max(0, totalRaw - events.length),
    validPlaysCount: events.length,
    uniqueSongsCount: uniqueMap.size,
    dateRangeLabel: events.length > 0 ? `${fmtMonth(minTs)} – ${fmtMonth(maxTs)}` : "No valid plays",
    topPreviewTracks: Array.from(uniqueMap.values()).sort((a, b) => b.plays - a.plays || b.ms - a.ms).slice(0, 3),
    events
  };
}

// ============================================================================
// APPLE MUSIC PRIVACY CSV CONVERTER (Play Activity.csv & Daily Tracks.csv)
// ============================================================================

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(field); field = ""; }
      else if (ch === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (ch !== "\r") field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export async function parseAndConvertAppleMusicCsv(fileOrText, options = {}, onProgress = null) {
  let fName = options.fileName || "Apple Music Play Activity.csv";
  let text = "";
  if (typeof fileOrText === "string") {
    text = fileOrText;
  } else if (fileOrText) {
    fName = fileOrText.name || fName;
    if (fName.toLowerCase().endsWith(".zip")) {
      throw new Error("Please unzip your Apple Privacy archive first and upload Apple Music Activity / Apple Music Play Activity.csv.");
    }
    text = await fileOrText.text();
  }
  if (text.startsWith("PK\u0003\u0004")) {
    throw new Error("Please unzip Apple_Media_Services.zip first and select the CSV file inside.");
  }

  // Strip BOM if present
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    throw new Error("Apple Music CSV appears empty or invalid.");
  }

  const headers = rows[0].map(h => h.trim().toLowerCase());
  const colIdx = (...aliases) => {
    for (const a of aliases) {
      const idx = headers.indexOf(a.toLowerCase());
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const iSong = colIdx("song name", "content name", "track description", "title", "track name");
  const iArtist = colIdx("artist name", "artist");
  const iAlbum = colIdx("album name", "container description", "container name", "album");
  const iDurMs = colIdx("play duration milliseconds", "media duration in milliseconds", "duration milliseconds");
  const iTime = colIdx("event end timestamp", "event start timestamp", "event timestamp", "event received timestamp", "date played");
  const iOffset = colIdx("utc offset in seconds");
  const iReason = colIdx("end reason type");
  const iPlayCount = colIdx("play count"); // present in Play History Daily Tracks.csv

  if (iSong === -1 || iTime === -1) {
    throw new Error("Could not find Apple Music columns (Song Name / Event Timestamp). Upload Apple Music Play Activity.csv.");
  }

  const totalRaw = rows.length - 1;
  const events = [];
  const uniqueMap = new Map();
  let minTs = Infinity, maxTs = 0;
  let totalValidPlays = 0;
  const CHUNK = 2500;

  for (let start = 1; start < rows.length; start += CHUNK) {
    const end = Math.min(rows.length, start + CHUNK);
    for (let i = start; i < end; i++) {
      const cols = rows[i];
      if (!cols || cols.length < 2) continue;

      let title = String(cols[iSong] || "").trim();
      let artist = iArtist !== -1 ? String(cols[iArtist] || "").trim() : "";
      const album = iAlbum !== -1 ? String(cols[iAlbum] || "").trim() : "";
      const rawTime = String(cols[iTime] || "").trim();
      if (!title || !rawTime) continue;

      // Support Play History Daily Tracks format ("YYYYMMDD" or "YYYY-MM-DD")
      let tsMs = /^\d{8}$/.test(rawTime)
        ? Date.parse(`${rawTime.slice(0, 4)}-${rawTime.slice(4, 6)}-${rawTime.slice(6, 8)}T12:00:00Z`)
        : Date.parse(rawTime);
      if (!tsMs || isNaN(tsMs)) continue;

      // Shift by UTC Offset In Seconds into local date/hour if provided
      const offsetSec = iOffset !== -1 ? (Number(cols[iOffset]) || 0) : 0;
      const localTsMs = tsMs + offsetSec * 1000;
      const dt = new Date(offsetSec ? localTsMs : tsMs);
      const useUTC = Boolean(offsetSec);

      let durMs = iDurMs !== -1 ? (Number(cols[iDurMs]) || 0) : 210000;
      const repeatCount = iPlayCount !== -1 ? Math.max(1, Number(cols[iPlayCount]) || 1) : 1;
      if (iDurMs !== -1 && durMs < 3000) continue; // ignore 0ms non-play log events
      if (durMs <= 0) durMs = 210000;

      // If Apple grouped "Artist - Song" inside Track Description
      if (!artist && title.includes(" - ")) {
        const parts = title.split(/\s+-\s+/);
        if (parts.length >= 2) {
          artist = parts[0].trim();
          title = parts.slice(1).join(" - ").trim();
        }
      }
      artist = artist || "Unknown Artist";

      const endReason = iReason !== -1 ? String(cols[iReason] || "").trim() : "";
      const skipped = endReason === "MANUALLY_TRACK_CHANGED" || durMs < 30000;

      const y = useUTC ? dt.getUTCFullYear() : dt.getFullYear();
      const m = (useUTC ? dt.getUTCMonth() : dt.getMonth()) + 1;
      const d = useUTC ? dt.getUTCDate() : dt.getDate();
      const hour = useUTC ? dt.getUTCHours() : dt.getHours();
      const dateStr = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const monthStr = dateStr.slice(0, 7);

      if (tsMs < minTs) minTs = tsMs;
      if (tsMs > maxTs) maxTs = tsMs;

      const tokenized = smartTokenizeArtists(artist);
      const cleanT = cleanTrackTitle(title);
      const canonicalKey = getCanonicalSongKey(title, tokenized.primaryArtist);
      const trackId = `am_${quickHash(canonicalKey)}`;
      const ytmEventId = `am_${quickHash(canonicalKey)}_${tsMs}_${repeatCount}`;
      const art = makeFallbackArt(title, "#FA243C");

      events.push({
        ytmEventId,
        trackIdOverride: trackId,
        playCount: repeatCount,
        source: "Apple Music",
        title,
        cleanTitle: cleanT,
        artist,
        primaryArtist: tokenized.primaryArtist,
        artists: tokenized.allArtists,
        album,
        canonicalKey,
        tsMs,
        dateStr,
        monthStr,
        hour,
        durationMs: durMs * repeatCount,
        skipped,
        art
      });

      const prev = uniqueMap.get(canonicalKey) || { title, artist, plays: 0, ms: 0, art };
      prev.plays += repeatCount;
      prev.ms += durMs * repeatCount;
      uniqueMap.set(canonicalKey, prev);
      totalValidPlays += repeatCount;
    }

    if (typeof onProgress === "function") {
      onProgress({ pct: Math.round(((end - 1) / Math.max(1, totalRaw)) * 100), processed: end - 1, total: totalRaw });
    }
    if (end < rows.length) await new Promise(res => setTimeout(res, 0));
  }

  const fmtMonth = (ts) => {
    const d = new Date(ts);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };

  return {
    source: "Apple Music",
    sourceFileName: fName,
    totalRaw,
    filteredOutCount: Math.max(0, totalRaw - events.length),
    validPlaysCount: totalValidPlays,
    uniqueSongsCount: uniqueMap.size,
    dateRangeLabel: events.length > 0 ? `${fmtMonth(minTs)} – ${fmtMonth(maxTs)}` : "No valid plays",
    topPreviewTracks: Array.from(uniqueMap.values()).sort((a, b) => b.plays - a.plays || b.ms - a.ms).slice(0, 3),
    events
  };
}

// ============================================================================
// FULL APPLE MUSIC PRIVACY FOLDER IMPORTER
// Reads the entire unzipped Apple Music Activity / Apple_Media_Services folder:
//   - Apple Music Play Activity.csv (exact timestamps, UTC offset, ms, skips)
//   - Apple Music - Play History Daily Tracks.csv (fills any uncovered dates)
//   - Apple Music Library Tracks.json / CSV (enriches genres, albums, years)
// ============================================================================

export async function parseAndConvertAppleMusicFolder(filesInput, options = {}, onProgress = null) {
  const fileArr = Array.from(filesInput || []).filter(Boolean);
  if (fileArr.length === 0) {
    throw new Error("Please select your unzipped Apple Music Activity folder.");
  }

  const getPath = (f) => String(f.webkitRelativePath || f.name || "").toLowerCase();
  const nonZip = fileArr.filter(f => !getPath(f).endsWith(".zip"));
  if (nonZip.length === 0) {
    throw new Error("Please unzip Apple_Media_Services.zip first and select the extracted Apple Music folder.");
  }

  // Classify relevant files inside the Apple Music export folder
  const libraryJsonFiles = nonZip.filter(f => getPath(f).includes("library") && getPath(f).endsWith(".json"));
  const playActivityFiles = nonZip.filter(f => {
    const p = getPath(f);
    return p.endsWith(".csv") && (p.includes("play activity") || p.includes("play_activity"));
  });
  const dailyHistoryFiles = nonZip.filter(f => {
    const p = getPath(f);
    return p.endsWith(".csv") && !playActivityFiles.includes(f) && (p.includes("daily tracks") || p.includes("play history") || p.includes("recently played"));
  });
  const fallbackCsvs = (!playActivityFiles.length && !dailyHistoryFiles.length)
    ? nonZip.filter(f => getPath(f).endsWith(".csv"))
    : [];

  if (!playActivityFiles.length && !dailyHistoryFiles.length && !fallbackCsvs.length && !libraryJsonFiles.length) {
    throw new Error("No Apple Music play history files found in this folder. Select the extracted 'Apple Music Activity' or 'Apple_Media_Services' folder.");
  }

  // 1. Build enrichment map from Apple Music Library Tracks.json (genre, album, release year)
  const metaMap = new Map();
  for (const jf of libraryJsonFiles) {
    try {
      const parsed = JSON.parse(await jf.text());
      const items = Array.isArray(parsed) ? parsed : (parsed?.tracks || parsed?.items || []);
      for (const item of items) {
        const title = String(item?.Title || item?.title || item?.["Song Name"] || "").trim();
        const artist = String(item?.Artist || item?.artist || item?.["Artist Name"] || "").trim();
        if (!title) continue;
        const tok = smartTokenizeArtists(artist || "Unknown Artist");
        const cKey = getCanonicalSongKey(title, tok.primaryArtist);
        metaMap.set(cKey, {
          album: String(item?.Album || item?.album || "").trim(),
          genre: String(item?.Genre || item?.genre || "").trim(),
          releaseYear: Number(item?.Year || item?.year || item?.["Release Year"]) || null
        });
      }
    } catch (_) { /* skip unreadable metadata JSON gracefully */ }
  }

  // 2. Parse primary Play Activity CSVs first (highest fidelity with timestamps & UTC offsets)
  const mergedEvents = [];
  const coveredDates = new Set();
  const seenEventIds = new Set();
  let totalRaw = 0;
  let processedFiles = 0;
  const allTargets = [...playActivityFiles, ...dailyHistoryFiles, ...fallbackCsvs];
  const totalTargets = Math.max(1, allTargets.length);

  const ingestFile = async (file, isSecondary) => {
    try {
      const res = await parseAndConvertAppleMusicCsv(file, { fileName: file.name }, (prog) => {
        if (typeof onProgress === "function") {
          const base = (processedFiles / totalTargets) * 100;
          const span = (1 / totalTargets) * (prog?.pct || 0);
          onProgress({ pct: Math.min(99, Math.round(base + span)), processed: processedFiles + 1, total: totalTargets });
        }
      });
      totalRaw += res.totalRaw || 0;
      for (const ev of res.events || []) {
        if (isSecondary && ev.dateStr && coveredDates.has(ev.dateStr)) continue;
        if (seenEventIds.has(ev.ytmEventId)) continue;
        seenEventIds.add(ev.ytmEventId);

        const meta = metaMap.get(ev.canonicalKey);
        if (meta) {
          if ((!ev.album || ev.album === "Apple Music") && meta.album) ev.album = meta.album;
          if (!ev.genre && meta.genre) ev.genre = meta.genre;
          if (!ev.releaseYear && meta.releaseYear) ev.releaseYear = meta.releaseYear;
        }
        if (!isSecondary && ev.dateStr) coveredDates.add(ev.dateStr);
        mergedEvents.push(ev);
      }
    } catch (_) { /* skip unrelated CSVs inside the folder */ }
    processedFiles++;
  };

  for (const f of playActivityFiles) await ingestFile(f, false);
  for (const f of dailyHistoryFiles) await ingestFile(f, true);
  for (const f of fallbackCsvs) await ingestFile(f, false);

  if (typeof onProgress === "function") {
    onProgress({ pct: 100, processed: totalTargets, total: totalTargets });
  }

  if (mergedEvents.length === 0) {
    throw new Error("Could not extract any valid Apple Music plays from the selected folder. Make sure it contains 'Apple Music Play Activity.csv' or 'Play History Daily Tracks.csv'.");
  }

  const uniqueMap = new Map();
  let minTs = Infinity, maxTs = 0, validPlaysCount = 0;
  for (const ev of mergedEvents) {
    const p = Math.max(1, Number(ev.playCount) || 1);
    validPlaysCount += p;
    if (ev.tsMs < minTs) minTs = ev.tsMs;
    if (ev.tsMs > maxTs) maxTs = ev.tsMs;
    const prev = uniqueMap.get(ev.canonicalKey) || { title: ev.title, artist: ev.artist, plays: 0, ms: 0 };
    prev.plays += p;
    prev.ms += ev.durationMs || 0;
    uniqueMap.set(ev.canonicalKey, prev);
  }

  const fmtMonth = (ts) => {
    const d = new Date(ts);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };
  const usedCount = playActivityFiles.length + dailyHistoryFiles.length + fallbackCsvs.length + libraryJsonFiles.length;

  return {
    source: "Apple Music",
    sourceFileName: `Apple Music Folder (${usedCount} file${usedCount === 1 ? "" : "s"})`,
    totalRaw,
    filteredOutCount: Math.max(0, totalRaw - mergedEvents.length),
    validPlaysCount,
    uniqueSongsCount: uniqueMap.size,
    dateRangeLabel: `${fmtMonth(minTs)} – ${fmtMonth(maxTs)}`,
    topPreviewTracks: Array.from(uniqueMap.values()).sort((a, b) => b.plays - a.plays || b.ms - a.ms).slice(0, 3),
    events: mergedEvents
  };
}
