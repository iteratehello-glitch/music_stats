/**
 * MuStats - 100% Client-Side YouTube Music Takeout Converter
 * - Parses Google Takeout watch-history.json (and watch-history.html fallback) in non-blocking chunks
 * - Strictly filters actual music plays (strips regular videos, Shorts, ads, podcasts, & deleted items)
 * - Normalizes song titles, strips "- Topic"/"VEVO", splits Label channels, & extracts 11-char ytVideoId
 * - Estimates chronological duration (marking < 30s gaps as partial/skipped) with deterministic ytmId
 */

import { cleanTrackTitle, getCanonicalSongKey, smartTokenizeArtists } from "./sanitizer.js";

const NOISE_KEYWORDS_RE = /\b(podcast|episode\s*#?\d+|full\s+lecture|audiobook|interview|trailer|gameplay|walkthrough|vlog|reaction|unboxing|review|tutorial)\b|#shorts/i;
const MUSIC_VIDEO_TITLE_RE = /\((official\s+(music\s+)?video|official\s+audio|lyric\s+video|lyrical|full\s+song|audio)\)|\[(official\s+(music\s+)?video|official\s+audio|lyric\s+video)\]/i;
const STRIP_TITLE_SUFFIX_RE = /\s*[\(\[](official\s+(music\s+)?video|official\s+audio|lyric\s+video|lyrical(\s+video)?|full\s+(song|video)|audio|4k|hd|uhd|mv)[\)\]]|\s*\|\s*(full\s+video|full\s+song|hd|4k).*$/gi;

const LABEL_CHANNELS = new Set([
  "t-series", "t-series apna punjab", "sony music india", "sony music", "zee music company",
  "saregama music", "saregama", "yrf", "tips official", "tips", "colors", "warner music",
  "republic records", "ultra bollywood", "speed records", "desi music factory", "ishtar music",
  "eros now music", "venus", "shemaroo filmi gaane"
]);

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

function extractVideoId(url) {
  if (!url || typeof url !== "string") return "";
  try {
    const m1 = url.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
    if (m1) return m1[1];
    const m2 = url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
    if (m2) return m2[1];
  } catch (_) {}
  return "";
}

function cleanChannelArtist(rawName) {
  let s = String(rawName || "").trim();
  s = s.replace(/\s*-\s*Topic$/i, "");
  s = s.replace(/\s*VEVO$/i, "");
  s = s.replace(/\s*-?\s*Official$/i, "");
  return s.trim();
}

function cleanSongAndArtist(rawTitle, rawChannel) {
  let title = String(rawTitle || "")
    .replace(/^(Watched|Listened to)\s+/i, "")
    .trim();
  title = title.replace(STRIP_TITLE_SUFFIX_RE, "").replace(/\s{2,}/g, " ").trim();

  let artist = cleanChannelArtist(rawChannel);
  const isLabel = LABEL_CHANNELS.has(artist.toLowerCase());

  if (isLabel) {
    // Parse "Song Title - Artist | Movie" or "Artist - Song Title"
    const pipeParts = title.split(/\s*\|\s*/).filter(Boolean);
    const mainPart = pipeParts[0] || title;
    const dashParts = mainPart.split(/\s+-\s+/).filter(Boolean);
    if (dashParts.length >= 2) {
      // Heuristic: in Indian label titles ("Song - Singer1, Singer2 | Movie") song comes first or check length
      title = dashParts[0].trim();
      const candArtist = dashParts.slice(1).join(", ").trim();
      if (candArtist && candArtist.length <= 64) artist = candArtist;
    } else if (pipeParts.length >= 2 && pipeParts[1].length <= 56) {
      title = mainPart.trim();
      artist = pipeParts[1].trim();
    }
  } else if (title.includes(" - ") && (!artist || /^various artists$/i.test(artist))) {
    const parts = title.split(/\s+-\s+/);
    if (parts.length >= 2) {
      artist = parts[0].trim();
      title = parts.slice(1).join(" - ").trim();
    }
  }

  title = title.replace(/\s*(?:HD|4K)$/i, "").trim();
  return { title: title || "Unknown Song", artist: artist || "Unknown Artist" };
}

function parseWatchHistoryHtml(htmlText) {
  if (typeof DOMParser === "undefined") {
    throw new Error("HTML parsing requires a browser DOMParser.");
  }
  const doc = new DOMParser().parseFromString(htmlText, "text/html");
  const cells = doc.querySelectorAll(".outer-cell, .content-cell");
  const entries = [];
  const seenBlocks = new Set();

  for (const cell of cells) {
    const bodyCell = cell.classList.contains("outer-cell")
      ? cell.querySelector(".content-cell")
      : cell;
    if (!bodyCell || seenBlocks.has(bodyCell)) continue;
    seenBlocks.add(bodyCell);

    const headerEl = cell.querySelector?.(".header-cell p, .mdl-typography--title");
    const header = (headerEl?.textContent || "").trim() || "YouTube";
    const links = Array.from(bodyCell.querySelectorAll("a"));
    if (!links.length) continue;

    const watchLink = links[0];
    const titleUrl = watchLink.getAttribute("href") || "";
    const channelLink = links[1] || null;
    const textLines = bodyCell.textContent.split("\n").map(s => s.trim()).filter(Boolean);
    const titleText = textLines[0] || `Watched ${watchLink.textContent.trim()}`;

    // Find trailing date string
    let timeIso = "";
    for (let i = textLines.length - 1; i >= 0; i--) {
      const parsed = Date.parse(textLines[i].replace(/\b([A-Z]{2,4})$/, "").trim()) || Date.parse(textLines[i]);
      if (!isNaN(parsed) && parsed > 946684800000) {
        timeIso = new Date(parsed).toISOString();
        break;
      }
    }

    entries.push({
      header,
      title: titleText,
      titleUrl,
      subtitles: channelLink ? [{ name: channelLink.textContent.trim(), url: channelLink.getAttribute("href") || "" }] : [],
      time: timeIso,
      details: bodyCell.textContent.includes("From Google Ads") ? [{ name: "From Google Ads" }] : []
    });
  }
  return entries;
}

export async function parseAndConvertYouTubeTakeout(fileOrText, options = {}, onProgress = null) {
  const {
    strictMusicOnly = true,
    includeMusicVideos = false,
    artMap = {},
    fileName = "watch-history.json"
  } = options;

  let nameLower = fileName.toLowerCase();
  let text = "";
  if (typeof fileOrText === "string") {
    text = fileOrText;
  } else if (fileOrText) {
    nameLower = (fileOrText.name || fileName).toLowerCase();
    if (nameLower.endsWith(".zip")) {
      throw new Error("Please unzip your Google Takeout archive first and upload Takeout / YouTube and YouTube Music / history / watch-history.json.");
    }
    text = await fileOrText.text();
  }

  if (text.startsWith("PK\u0003\u0004")) {
    throw new Error("Please unzip your Google Takeout archive first and upload watch-history.json.");
  }

  let rawEntries;
  if (nameLower.endsWith(".html") || nameLower.endsWith(".htm") || text.trimStart().startsWith("<")) {
    rawEntries = parseWatchHistoryHtml(text);
  } else {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new Error("Expected a Google Takeout watch-history.json array.");
    }
    rawEntries = parsed;
  }

  const totalRaw = rawEntries.length;
  const rawValid = [];
  const CHUNK = 2000;

  for (let start = 0; start < totalRaw; start += CHUNK) {
    const end = Math.min(totalRaw, start + CHUNK);
    for (let i = start; i < end; i++) {
      const e = rawEntries[i];
      if (!e || typeof e.title !== "string" || typeof e.titleUrl !== "string" || !e.time) continue;

      // Drop ads
      if (Array.isArray(e.details) && e.details.some(d => /from google ads/i.test(d?.name || ""))) continue;

      // Drop deleted/private/Shorts/non-watch
      const lowerTitle = e.title.toLowerCase();
      if (!lowerTitle.startsWith("watched ") && !lowerTitle.startsWith("listened to ")) continue;
      if (e.titleUrl.includes("/shorts/")) continue;
      if (/video that has been removed|watched https?:\/\//i.test(e.title)) continue;
      if (!Array.isArray(e.subtitles) || !e.subtitles[0]?.name) continue;

      const tsMs = Date.parse(e.time);
      if (isNaN(tsMs) || tsMs <= 0) continue;

      const channelName = String(e.subtitles[0].name || "").trim();
      const header = String(e.header || "").trim();

      // Exclude obvious non-music keywords even inside YT Music
      if (NOISE_KEYWORDS_RE.test(e.title) || NOISE_KEYWORDS_RE.test(channelName)) continue;

      const isStrictMusic =
        header === "YouTube Music" ||
        e.titleUrl.includes("music.youtube.com") ||
        /\s-\sTopic$/i.test(channelName);

      const isOfficialMusicVideo =
        includeMusicVideos &&
        (
          /vevo$/i.test(channelName) ||
          LABEL_CHANNELS.has(cleanChannelArtist(channelName).toLowerCase()) ||
          MUSIC_VIDEO_TITLE_RE.test(e.title)
        );

      if (strictMusicOnly) {
        if (!isStrictMusic && !isOfficialMusicVideo) continue;
      } else {
        const looksLikeTrack = isStrictMusic || isOfficialMusicVideo || /\s-\s/.test(e.title);
        if (!looksLikeTrack) continue;
      }

      const ytVideoId = extractVideoId(e.titleUrl);
      if (!ytVideoId) continue;

      const cleaned = cleanSongAndArtist(e.title, channelName);
      rawValid.push({
        ytVideoId,
        title: cleaned.title,
        artist: cleaned.artist,
        tsMs,
        timeIso: e.time
      });
    }

    if (typeof onProgress === "function") {
      onProgress({
        pct: Math.round((end / Math.max(1, totalRaw)) * 100),
        processed: end,
        total: totalRaw
      });
    }
    if (end < totalRaw) {
      await new Promise(res => setTimeout(res, 0));
    }
  }

  // Sort chronologically ascending for duration & skip inference
  rawValid.sort((a, b) => a.tsMs - b.tsMs);

  const uniqueSongPreview = new Map();
  const events = [];
  let minTs = Infinity;
  let maxTs = 0;

  for (let i = 0; i < rawValid.length; i++) {
    const cur = rawValid[i];
    const next = rawValid[i + 1];
    const cachedDuration = Number(artMap?.[cur.ytVideoId]?.durationMs || artMap?.[cur.ytVideoId]?.trackTimeMillis || 0);
    const defaultMs = cachedDuration > 30000 ? Math.min(cachedDuration, 600000) : 210000;

    let durationMs = defaultMs;
    let skipped = false;
    if (next) {
      const gap = next.tsMs - cur.tsMs;
      if (gap > 0 && gap < 30000) {
        durationMs = gap;
        skipped = true;
      } else if (gap >= 30000 && gap <= 300000) {
        durationMs = cachedDuration > 30000 ? Math.min(gap, cachedDuration) : Math.min(gap, 210000);
      }
    }

    const dt = new Date(cur.tsMs);
    const dateStr = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const monthStr = dateStr.slice(0, 7);
    const hour = dt.getHours();

    if (cur.tsMs < minTs) minTs = cur.tsMs;
    if (cur.tsMs > maxTs) maxTs = cur.tsMs;

    const tokenized = smartTokenizeArtists(cur.artist);
    const cleanT = cleanTrackTitle(cur.title);
    const canonicalKey = getCanonicalSongKey(cur.title, tokenized.primaryArtist);
    const ytmEventId = `ytm_${cur.ytVideoId}_${cur.tsMs}`;

    const ev = {
      ytmEventId,
      ytVideoId: cur.ytVideoId,
      source: "ytmusic",
      title: cur.title,
      cleanTitle: cleanT,
      artist: cur.artist,
      primaryArtist: tokenized.primaryArtist,
      artists: tokenized.allArtists,
      canonicalKey,
      tsMs: cur.tsMs,
      dateStr,
      monthStr,
      hour,
      durationMs,
      skipped,
      art: `https://i.ytimg.com/vi/${cur.ytVideoId}/mqdefault.jpg`
    };
    events.push(ev);

    const prev = uniqueSongPreview.get(canonicalKey) || {
      ytVideoId: cur.ytVideoId,
      title: cur.title,
      artist: cur.artist,
      plays: 0,
      ms: 0,
      art: ev.art
    };
    prev.plays += 1;
    prev.ms += durationMs;
    uniqueSongPreview.set(canonicalKey, prev);
  }

  const fmtMonth = (ts) => {
    const d = new Date(ts);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
  };

  const topPreviewTracks = Array.from(uniqueSongPreview.values())
    .sort((a, b) => b.plays - a.plays || b.ms - a.ms)
    .slice(0, 3);

  return {
    sourceFileName: fileName,
    totalRaw,
    filteredOutCount: Math.max(0, totalRaw - events.length),
    validPlaysCount: events.length,
    uniqueSongsCount: uniqueSongPreview.size,
    dateRangeLabel: events.length > 0 ? `${fmtMonth(minTs)} – ${fmtMonth(maxTs)}` : "No valid plays",
    topPreviewTracks,
    events
  };
}
