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
// FULL APPLE MUSIC ACTIVITY FOLDER -> EXACT BITCHORD BACKUP CONVERTER
// Follows exact 4-file pipeline:
//   1. Apple Music Library Tracks.json (priority 1 metadata by Track Identifier)
//   2. Apple Music Play Activity.csv (streamed line-by-line -> songToAlbum map)
//   3. Apple Music - Track Play History.csv (last-played timestamp lookup)
//   4. Apple Music - Play History Daily Tracks.csv (PRIMARY pre-aggregated source)
// Outputs exact BitChord backup schema (bitchordBackup) with parity:
//   sum(hours) === sum(days) === sum(tracks.ms) === sum(artists.ms)
// ============================================================================

function parseCsvLine(line) {
  const cols = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { cols.push(field); field = ""; }
      else if (ch !== "\r") field += ch;
    }
  }
  cols.push(field);
  return cols;
}

async function streamFileLines(file, onLine) {
  if (typeof file?.stream === "function" && typeof TextDecoder !== "undefined") {
    const reader = file.stream().getReader();
    const decoder = new TextDecoder("utf-8");
    let carry = "";
    let first = true;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      let chunk = decoder.decode(value, { stream: true });
      if (first && chunk.charCodeAt(0) === 0xFEFF) chunk = chunk.slice(1);
      first = false;
      const lines = (carry + chunk).split("\n");
      carry = lines.pop() || "";
      for (const ln of lines) onLine(ln);
    }
    carry += decoder.decode();
    if (carry.length > 0) onLine(carry);
    return;
  }
  let text = await file.text();
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  for (const ln of text.split("\n")) onLine(ln);
}

function getPrimaryArtist(rawArtist) {
  const s = String(rawArtist || "").trim();
  if (!s) return "Unknown Artist";
  const first = s.split(",")[0].trim();
  return first || s;
}

async function tryReadLibraryTracksJson(file) {
  const lower = String(file?.name || "").toLowerCase();
  if (lower.endsWith(".json")) {
    return JSON.parse(await file.text());
  }
  // Minimal browser ZIP extraction for single-entry Apple Music Library Tracks.json.zip
  if (lower.endsWith(".zip") && typeof file.arrayBuffer === "function") {
    const buf = new Uint8Array(await file.arrayBuffer());
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (dv.byteLength < 30 || dv.getUint32(0, true) !== 0x04034b50) return null;
    const method = dv.getUint16(8, true);
    const compSize = dv.getUint32(18, true);
    const nameLen = dv.getUint16(26, true);
    const extraLen = dv.getUint16(28, true);
    const dataStart = 30 + nameLen + extraLen;
    const slice = buf.subarray(dataStart, dataStart + compSize);
    if (method === 0) {
      return JSON.parse(new TextDecoder("utf-8").decode(slice));
    }
    if (method === 8 && typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([slice]).stream().pipeThrough(ds);
      const out = await new Response(stream).text();
      return JSON.parse(out);
    }
  }
  return null;
}

export async function parseAndConvertAppleMusicFolder(filesInput, options = {}, onProgress = null) {
  const fileArr = Array.from(filesInput || []).filter(Boolean);
  if (fileArr.length === 0) {
    throw new Error("Please select your unzipped Apple Music Activity folder.");
  }

  const getPath = (f) => String(f.webkitRelativePath || f.name || "").toLowerCase();
  const report = (pct, label) => {
    if (typeof onProgress === "function") onProgress({ pct: Math.max(0, Math.min(100, Math.round(pct))), label });
  };

  // Match the 4 Apple Music source files
  const libraryFiles = fileArr.filter(f => {
    const p = getPath(f);
    return p.includes("library tracks") && (p.endsWith(".json") || p.endsWith(".json.zip"));
  });
  const playActivityFile = fileArr.find(f => {
    const p = getPath(f);
    return p.endsWith(".csv") && (p.includes("play activity") || p.includes("play_activity"));
  }) || null;
  const trackHistoryFile = fileArr.find(f => {
    const p = getPath(f);
    return p.endsWith(".csv") && p.includes("track play history");
  }) || null;
  const dailyTracksFile = fileArr.find(f => {
    const p = getPath(f);
    return p.endsWith(".csv") && (p.includes("play history daily tracks") || p.includes("daily tracks"));
  }) || null;

  if (!dailyTracksFile) {
    throw new Error("Could not find 'Apple Music - Play History Daily Tracks.csv' in the selected folder. Please select the extracted 'Apple Music Activity' folder.");
  }

  // 1. Priority-1 metadata map from Apple Music Library Tracks.json(.zip)
  report(5, "Indexing Library Tracks metadata…");
  const libById = new Map();
  for (const lf of libraryFiles) {
    try {
      const parsed = await tryReadLibraryTracksJson(lf);
      const items = Array.isArray(parsed) ? parsed : (parsed?.tracks || parsed?.items || []);
      for (const item of items) {
        const title = String(item?.Title || item?.title || "").trim();
        if (!title) continue;
        const artist = String(item?.Artist || item?.artist || "").trim();
        const album = String(item?.Album || item?.album || "").trim() || null;
        const albumArtist = String(item?.["Album Artist"] || item?.albumArtist || "").trim() || null;
        const meta = { title, artist, album, albumArtist };
        const id1 = item?.["Apple Music Track Identifier"];
        const id2 = item?.["Track Identifier"];
        if (id1 !== undefined && id1 !== null && String(id1).trim() !== "") libById.set(String(id1).trim(), meta);
        if (id2 !== undefined && id2 !== null && String(id2).trim() !== "") libById.set(String(id2).trim(), meta);
      }
    } catch (_) { /* continue gracefully if zip cannot be decoded */ }
  }

  // 2. Priority-2 album fallback map by streaming Apple Music Play Activity.csv
  const songToAlbum = new Map();
  if (playActivityFile) {
    report(18, "Scanning Play Activity for album metadata…");
    let headerParsed = false;
    let iSong = -1, iAlbum = -1;
    await streamFileLines(playActivityFile, (rawLine) => {
      if (!rawLine || !rawLine.trim()) return;
      const cols = parseCsvLine(rawLine);
      if (!headerParsed) {
        const headers = cols.map(h => h.trim().toLowerCase());
        iSong = headers.indexOf("song name");
        if (iSong === -1) iSong = headers.indexOf("content name");
        iAlbum = headers.indexOf("album name");
        if (iAlbum === -1) iAlbum = headers.indexOf("container description");
        headerParsed = true;
        return;
      }
      if (iSong === -1 || iAlbum === -1) return;
      const sName = String(cols[iSong] || "").trim().toLowerCase();
      const aName = String(cols[iAlbum] || "").trim();
      if (sName && aName && !songToAlbum.has(sName)) {
        songToAlbum.set(sName, aName);
      }
    });
  }

  // 3. Last-played timestamp lookup from Apple Music - Track Play History.csv
  const lastPlayedMap = new Map();
  if (trackHistoryFile) {
    report(42, "Reading Track Play History timestamps…");
    let headerParsed = false;
    let iTrackName = -1, iLastDate = -1;
    await streamFileLines(trackHistoryFile, (rawLine) => {
      if (!rawLine || !rawLine.trim()) return;
      const cols = parseCsvLine(rawLine);
      if (!headerParsed) {
        const headers = cols.map(h => h.trim().toLowerCase());
        iTrackName = headers.indexOf("track name");
        if (iTrackName === -1) iTrackName = headers.indexOf("track description");
        iLastDate = headers.indexOf("last played date");
        headerParsed = true;
        return;
      }
      if (iTrackName === -1 || iLastDate === -1) return;
      const key = String(cols[iTrackName] || "").trim().toLowerCase();
      const ts = Date.parse(String(cols[iLastDate] || "").trim());
      if (key && ts && !isNaN(ts)) {
        const prev = lastPlayedMap.get(key) || 0;
        if (ts > prev) lastPlayedMap.set(key, ts);
      }
    });
  }

  // 4. Primary source: Apple Music - Play History Daily Tracks.csv
  report(55, "Converting Play History Daily Tracks…");
  const monthsMap = new Map();
  const ensureMonth = (ym) => {
    if (!monthsMap.has(ym)) {
      monthsMap.set(ym, {
        version: 1,
        month: ym,
        tracksMap: new Map(),
        artistsMap: new Map(),
        albumsMap: new Map(),
        hours: new Array(24).fill(0),
        days: {},
        trackDays: {},
        artistDays: {},
        albumDays: {}
      });
    }
    return monthsMap.get(ym);
  };

  let headerParsed = false;
  let iTrackId = -1, iDate = -1, iHours = -1, iDurMs = -1, iPlayCount = -1, iDesc = -1;
  let totalRaw = 0, skippedRows = 0, validPlaysCount = 0;
  let minMonth = "9999-99", maxMonth = "0000-00";
  const uniqueTracksPreview = new Map();

  const resolveArtistAndTitle = (desc) => {
    const raw = String(desc || "").trim();
    const parts = raw.split(" - ");
    if (parts.length < 2) {
      return { artist: "Unknown Artist", title: raw };
    }
    if (parts.length === 2) {
      return { artist: parts[0].trim() || "Unknown Artist", title: parts[1].trim() || raw };
    }
    // Multiple " - ": pick the split whose title exists in songToAlbum
    for (let s = 1; s < parts.length; s++) {
      const candArtist = parts.slice(0, s).join(" - ").trim();
      const candTitle = parts.slice(s).join(" - ").trim();
      if (candTitle && songToAlbum.has(candTitle.toLowerCase())) {
        return { artist: candArtist || "Unknown Artist", title: candTitle };
      }
    }
    return { artist: parts[0].trim() || "Unknown Artist", title: parts.slice(1).join(" - ").trim() || raw };
  };

  const addDayEntry = (obj, dateStr, ms, plays) => {
    if (!obj[dateStr]) obj[dateStr] = { ms: 0, plays: 0 };
    obj[dateStr].ms += ms;
    obj[dateStr].plays += plays;
  };

  await streamFileLines(dailyTracksFile, (rawLine) => {
    if (!rawLine || !rawLine.trim()) return;
    const cols = parseCsvLine(rawLine);
    if (!headerParsed) {
      const headers = cols.map(h => h.trim().toLowerCase());
      iTrackId = headers.indexOf("track identifier");
      iDate = headers.indexOf("date played");
      iHours = headers.indexOf("hours");
      iDurMs = headers.indexOf("play duration milliseconds");
      iPlayCount = headers.indexOf("play count");
      iDesc = headers.indexOf("track description");
      headerParsed = true;
      return;
    }

    totalRaw++;
    const rawDur = iDurMs !== -1 ? (Number(cols[iDurMs]) || 0) : 0;
    const rawPlays = iPlayCount !== -1 ? (Number(cols[iPlayCount]) || 0) : 0;
    if (rawDur <= 0 && rawPlays <= 0) { skippedRows++; return; }

    const rawDate = iDate !== -1 ? String(cols[iDate] || "").trim().replace(/-/g, "") : "";
    if (!/^\d{8}$/.test(rawDate)) { skippedRows++; return; }

    const yyyy = rawDate.slice(0, 4);
    const mm = rawDate.slice(4, 6);
    const dd = rawDate.slice(6, 8);
    const mNum = parseInt(mm, 10);
    const dNum = parseInt(dd, 10);
    if (mNum < 1 || mNum > 12 || dNum < 1 || dNum > 31) { skippedRows++; return; }

    const rawTrackId = iTrackId !== -1 ? String(cols[iTrackId] || "").trim() : "";
    const libMatch = rawTrackId ? libById.get(rawTrackId) : null;
    const desc = iDesc !== -1 ? String(cols[iDesc] || "").trim() : "";
    if ((!desc || desc.toUpperCase() === "N/A") && !libMatch) { skippedRows++; return; }

    let title, artist, album = null, albumArtist = null;
    if (libMatch) {
      title = libMatch.title;
      artist = libMatch.artist || "Unknown Artist";
      album = libMatch.album || null;
      albumArtist = libMatch.albumArtist || null;
    } else {
      const split = resolveArtistAndTitle(desc);
      artist = split.artist;
      title = split.title;
    }
    if (!album && title) {
      album = songToAlbum.get(title.toLowerCase()) || null;
    }
    if (!title) { skippedRows++; return; }

    const hourRaw = iHours !== -1 ? parseInt(cols[iHours], 10) : 0;
    const hour = isNaN(hourRaw) ? 0 : Math.max(0, Math.min(23, hourRaw));
    const ms = Math.max(0, Math.round(rawDur));
    const plays = Math.max(0, Math.round(rawPlays));

    const ym = `${yyyy}-${mm}`;
    const dateStr = `${yyyy}-${mm}-${dd}`;
    const dayKey = String(dNum);
    if (ym < minMonth) minMonth = ym;
    if (ym > maxMonth) maxMonth = ym;

    const approxTs = Date.UTC(parseInt(yyyy, 10), mNum - 1, dNum, hour, 0, 0);
    const monthEndTs = Date.UTC(parseInt(yyyy, 10), mNum, 0, 23, 59, 59, 999);
    const histKey = desc ? desc.toLowerCase() : `${artist} - ${title}`.toLowerCase();
    const histLast = lastPlayedMap.get(histKey) || 0;
    const last = (histLast > 0 && histLast <= monthEndTs) ? Math.max(histLast, approxTs) : approxTs;

    const trackId = (rawTrackId && /^\d+$/.test(rawTrackId))
      ? `am_${rawTrackId}`
      : `${artist.toLowerCase()}\u001f${title.toLowerCase()}`;

    const primaryArtist = getPrimaryArtist(artist);
    const artistKey = primaryArtist.toLowerCase();

    const mObj = ensureMonth(ym);
    mObj.hours[hour] += ms;
    mObj.days[dayKey] = (mObj.days[dayKey] || 0) + ms;
    addDayEntry(mObj.trackDays, dateStr, ms, plays);
    addDayEntry(mObj.artistDays, dateStr, ms, plays);

    // Track entry
    let tRec = mObj.tracksMap.get(trackId);
    if (!tRec) {
      tRec = {
        id: trackId,
        title,
        artist,
        album,
        albumId: null,
        artistId: null,
        art: null,
        ms: 0,
        plays: 0,
        last: 0,
        days: {}
      };
      mObj.tracksMap.set(trackId, tRec);
    }
    tRec.ms += ms;
    tRec.plays += plays;
    if (last > tRec.last) tRec.last = last;
    if (!tRec.album && album) tRec.album = album;
    addDayEntry(tRec.days, dateStr, ms, plays);

    // Artist entry (single primary artist -> exact parity with days/hours/tracks)
    let aRec = mObj.artistsMap.get(artistKey);
    if (!aRec) {
      aRec = {
        name: primaryArtist,
        sub: null,
        art: null,
        id: null,
        ms: 0,
        plays: 0,
        key: artistKey,
        days: {}
      };
      mObj.artistsMap.set(artistKey, aRec);
    }
    aRec.ms += ms;
    aRec.plays += plays;
    addDayEntry(aRec.days, dateStr, ms, plays);

    // Album entry (only when album is known)
    if (album) {
      const sub = albumArtist || primaryArtist;
      const albKey = `${album.toLowerCase()}\u001f${sub.toLowerCase()}`;
      let albRec = mObj.albumsMap.get(albKey);
      if (!albRec) {
        albRec = {
          name: album,
          sub,
          art: null,
          id: null,
          ms: 0,
          plays: 0,
          key: albKey,
          days: {}
        };
        mObj.albumsMap.set(albKey, albRec);
      }
      albRec.ms += ms;
      albRec.plays += plays;
      addDayEntry(albRec.days, dateStr, ms, plays);
      addDayEntry(mObj.albumDays, dateStr, ms, plays);
    }

    validPlaysCount += plays;
    const prevPrev = uniqueTracksPreview.get(trackId) || { title, artist: primaryArtist, plays: 0, ms: 0 };
    prevPrev.plays += plays;
    prevPrev.ms += ms;
    uniqueTracksPreview.set(trackId, prevPrev);
  });

  if (monthsMap.size === 0) {
    throw new Error("No valid rows found in 'Apple Music - Play History Daily Tracks.csv'.");
  }

  const sortDesc = (a, b) => (b.ms - a.ms) || (b.plays - a.plays);
  const listening = Array.from(monthsMap.values())
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(m => ({
      version: 1,
      month: m.month,
      tracks: Array.from(m.tracksMap.values()).sort(sortDesc),
      artists: Array.from(m.artistsMap.values()).sort(sortDesc),
      albums: Array.from(m.albumsMap.values()).sort(sortDesc),
      hours: m.hours,
      days: m.days,
      trackDays: m.trackDays,
      artistDays: m.artistDays,
      albumDays: m.albumDays
    }));

  const bitchordBackup = {
    app: "bitchord",
    version: 1,
    versionName: "1.9.1",
    exportedAt: new Date().toISOString(),
    settings: {},
    listening
  };

  report(100, "Conversion complete");

  const fmtYM = (ym) => {
    const [yy, mm] = ym.split("-");
    return `${MONTHS_SHORT[parseInt(mm, 10) - 1] || mm} ${yy}`;
  };
  const usedFiles = [dailyTracksFile, playActivityFile, trackHistoryFile, ...libraryFiles].filter(Boolean).length;

  return {
    source: "Apple Music",
    sourceFileName: `bitchord-apple-music-import.json (${usedFiles} files)`,
    totalRaw,
    filteredOutCount: skippedRows,
    validPlaysCount,
    uniqueSongsCount: uniqueTracksPreview.size,
    dateRangeLabel: `${fmtYM(minMonth)} – ${fmtYM(maxMonth)}`,
    topPreviewTracks: Array.from(uniqueTracksPreview.values()).sort(sortDesc).slice(0, 3),
    events: [],
    bitchordBackup
  };
}
