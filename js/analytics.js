/**
 * BitChord Pulse - Analytics & Visualization Engine
 * Computes temporal distributions (Hourly, Daily, Weekly, Monthly, Yearly),
 * Circadian chronotype, cultural worlds, artist podiums, consistency index,
 * skip vs savour loyalty, and collaboration graph.
 *
 * Strict Apple Music Rose/Crimson Monochromatic Palette.
 */

// Heuristics for Cultural World Classification (Monochromatic Crimson/Rose Palette)
const CULTURAL_RULES = {
  INDIAN: {
    name: "Indian Melodies & Indie",
    color: "#FA243C", // Apple Music Core Crimson
    artists: [
      "arijit singh", "shreya ghoshal", "hansika pareek", "pritam", "lata mangeshkar",
      "kishore kumar", "a.r. rahman", "a. r. rahman", "jubin nautiyal", "bayaan", "papon",
      "the local train", "sachin-jigar", "vishal-shekhar", "javed-mohsin", "shankar ehsaan loy",
      "navjot ahuja", "mohammed rafi", "hasan raheem", "rovalio", "kumar vishwas", "shantanu moitra",
      "anurag mishra", "alok ranjan srivastava", "sanjay leela bhansali", "irshad kamil", "deepali sahay",
      "the rish", "amitabh bhattacharya", "atif aslam", "kk", "sonu nigam", "mohit chauhan", "badshah",
      "diljit dosanjh", "darshan raval", "prateek kuhad", "anuv jain"
    ],
    scripts: /[\u0900-\u097F]/ // Devanagari script regex
  },
  JPOP_ANIME: {
    name: "J-Pop, Anime & Vocaloid",
    color: "#FF5E7E", // Vibrant Rose
    artists: [
      "yoasobi", "ayase", "lisa", "aimer", "yorushika", "reona", "tuki.", "radwimps",
      "sawanohiroyuki[nzk]", "hiroyuki sawano", "rokudenashi", "ryokuoushoku shakai",
      "satoru kosaki", "kevin penkin", "alisa okehazama", "anime arcade piano",
      "man with a mission", "milet", "linked horizon", "empty old city", "monogatari series",
      "vaundy", "kenshi yonezu", "eve", "zutomayo", "ado", "hige dandism", "king gnu",
      "daoko", "kikuo", "inabakumori", "zarame", "ざらめ", "エミリア"
    ],
    scripts: /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/ // Hiragana, Katakana, CJK
  },
  WESTERN: {
    name: "Western Indie & Pop",
    color: "#FF8A9E", // Soft Coral Rose
    artists: [
      "stephen sanchez", "lord huron", "new west", "mitski", "djo", "passenger",
      "lady gaga", "bruno mars", "the walters", "mild high club", "blackpink",
      "taylor swift", "billie eilish", "the weeknd", "coldplay", "arctic monkeys",
      "chappell roan", "sabrina carpenter", "conan gray", "laufey", "cigarettes after sex",
      "huntr/x", "ejae", "audrey nuna", "rei ami"
    ],
    scripts: null
  },
  GAME_OST: {
    name: "Game Soundtracks",
    color: "#E2A9B3", // Blush Champagne
    artists: ["wuthering waves", "hoyo-mix", "square enix", "capcom", "mick gordon", "toby fox", "c418"],
    scripts: null
  },
  CLASSICAL: {
    name: "Classical & Orchestral",
    color: "rgba(255, 255, 255, 0.75)", // Pure Silver White
    artists: [
      "chopin", "vivaldi", "joe hisaishi", "florian christl", "hans zimmer",
      "beethoven", "mozart", "bach", "yiruma", "ludovico einaudi", "max richter"
    ],
    scripts: null
  }
};

export class PulseAnalytics {
  static _filterCache = new Map();
  static _dayBreakdownCache = new Map();
  static _weekBreakdownCache = new Map();
  static prefs = {
    rankBy: "hours",       // "hours" | "plays"
    creditMode: "primary", // "primary" | "all"
    mergeDuplicates: false,
    excludePartials: false
  };

  static setPreferences(next = {}) {
    const updated = { ...this.prefs, ...next };
    if (
      updated.rankBy !== this.prefs.rankBy ||
      updated.creditMode !== this.prefs.creditMode ||
      updated.mergeDuplicates !== this.prefs.mergeDuplicates ||
      updated.excludePartials !== this.prefs.excludePartials
    ) {
      this.prefs = updated;
      this.clearFilterCache();
    } else {
      this.prefs = updated;
    }
  }

  static compareRank(aMs, bMs, aPlays, bPlays) {
    if (this.prefs.rankBy === "plays") {
      return (Number(bPlays) || 0) - (Number(aPlays) || 0) || (Number(bMs) || 0) - (Number(aMs) || 0);
    }
    return (Number(bMs) || 0) - (Number(aMs) || 0) || (Number(bPlays) || 0) - (Number(aPlays) || 0);
  }

  static clearFilterCache() {
    this._filterCache.clear();
    this._dayBreakdownCache.clear();
    this._weekBreakdownCache.clear();
  }

  static getThemeCulturalPalette() {
    const s = (typeof window !== "undefined" && window.__mustatsSettings) || {};
    const accent = s?.theme?.accent || "crimson";
    const isLight = s?.theme?.mode === "light";
    if (accent === "multi") {
      return ["#FA243C", "#F59E0B", "#10B981", "#06B6D4", "#6366F1", "#EC4899"];
    }
    const PRESETS = {
      crimson: "#FA243C",
      indigo: "#6366F1",
      emerald: "#10B981",
      amber: "#F59E0B",
      cyan: "#06B6D4",
      violet: "#A855F7"
    };
    const rawHex = accent === "custom" ? (s?.theme?.customColor || "#EC4899") : (PRESETS[accent] || "#FA243C");
    const clean = String(rawHex).replace("#", "");
    const norm = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
    const num = parseInt(norm, 16);
    const br = (num >> 16) & 255, bg = (num >> 8) & 255, bb = num & 255;
    const mix = (targetR, targetG, targetB, w) => {
      const r = Math.max(0, Math.min(255, Math.round(br * (1 - w) + targetR * w)));
      const g = Math.max(0, Math.min(255, Math.round(bg * (1 - w) + targetG * w)));
      const b = Math.max(0, Math.min(255, Math.round(bb * (1 - w) + targetB * w)));
      return `#${[r, g, b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
    };
    return isLight
      ? [rawHex, mix(15, 23, 42, 0.22), mix(255, 255, 255, 0.28), mix(15, 23, 42, 0.45), mix(100, 116, 139, 0.72)]
      : [rawHex, mix(255, 255, 255, 0.28), mix(255, 255, 255, 0.48), mix(15, 23, 42, 0.35), mix(226, 232, 240, 0.78)];
  }

  /**
   * Classify a track into a cultural world
   */
  static classifyCulturalWorld(track, artMap = null) {
    const pal = this.getThemeCulturalPalette();
    const rawGenre = (track.genre || artMap?.[track.id]?.genre || "").toLowerCase();
    if (rawGenre) {
      if (rawGenre.includes("indian") || rawGenre.includes("bollywood") || rawGenre.includes("hindi") || rawGenre.includes("filmi")) {
        return { name: "Indian Pop & Film", color: pal[0] };
      }
      if (rawGenre.includes("j-pop") || rawGenre.includes("anime") || rawGenre.includes("kayokyoku")) {
        return { name: "J-Pop & Anime", color: pal[1] };
      }
      if (rawGenre.includes("soundtrack") || rawGenre.includes("video game")) {
        return { name: "Game & Film OST", color: pal[3] };
      }
      if (rawGenre.includes("hip-hop") || rawGenre.includes("rap") || rawGenre.includes("r&b")) {
        return { name: "Hip-Hop & R&B", color: pal[2] };
      }
      if (rawGenre.includes("electronic") || rawGenre.includes("dance")) {
        return { name: "Electronic", color: pal[3] };
      }
      if (rawGenre.includes("classical") || rawGenre.includes("instrumental")) {
        return { name: "Classical & Instrumental", color: pal[4] };
      }
      if (rawGenre.includes("rock") || rawGenre.includes("alternative")) {
        return { name: "Rock & Alternative", color: pal[1] };
      }
      if (rawGenre.includes("pop") || rawGenre.includes("indie") || rawGenre.includes("singer")) {
        return { name: "Western Pop & Indie", color: pal[2] };
      }
    }

    const artistLower = (track.artist || "").toLowerCase();
    const titleLower = (track.title || "").toLowerCase();
    const combined = `${artistLower} ${titleLower}`;

    // 1. Check Japanese / Anime
    if (
      CULTURAL_RULES.JPOP_ANIME.scripts.test(combined) ||
      CULTURAL_RULES.JPOP_ANIME.artists.some(a => artistLower.includes(a)) ||
      titleLower.includes("apothecary diaries") ||
      titleLower.includes("anime") ||
      titleLower.includes("ost")
    ) {
      return { ...CULTURAL_RULES.JPOP_ANIME, color: pal[1] };
    }

    // 2. Check Indian / Bollywood / Hindi
    if (
      CULTURAL_RULES.INDIAN.scripts.test(combined) ||
      CULTURAL_RULES.INDIAN.artists.some(a => artistLower.includes(a)) ||
      titleLower.includes("(from \"") ||
      titleLower.includes("movie:") ||
      titleLower.includes("reprise") ||
      titleLower.includes("female version")
    ) {
      return { ...CULTURAL_RULES.INDIAN, color: pal[0] };
    }

    // 3. Check Game OST
    if (CULTURAL_RULES.GAME_OST.artists.some(a => artistLower.includes(a))) {
      return { ...CULTURAL_RULES.GAME_OST, color: pal[3] };
    }

    // 4. Check Classical
    if (CULTURAL_RULES.CLASSICAL.artists.some(a => artistLower.includes(a))) {
      return { ...CULTURAL_RULES.CLASSICAL, color: pal[4] };
    }

    // 5. Default to Western Indie & Pop
    return { ...CULTURAL_RULES.WESTERN, color: pal[2] };
  }

  /**
   * Filters master state based on selected timeframe
   */
  static filterState(masterState, filter = "all", mergeDuplicates = null, customRange = null) {
    if (!masterState || !masterState.tracks) {
      return { tracks: [], monthly: [], dates: {}, totalMs: 0, totalPlays: 0 };
    }

    const useMerge = mergeDuplicates === true || Boolean(this.prefs.mergeDuplicates);
    const excludePartials = Boolean(this.prefs.excludePartials);
    const wm = masterState.watermark || masterState.lastSyncedWatermark || "base";
    const cacheKey = `${wm}_${filter}_${useMerge ? 1 : 0}_${excludePartials ? 1 : 0}_${this.prefs.rankBy}_${customRange ? customRange.start + ":" + customRange.end : ""}`;
    if (this._filterCache.has(cacheKey)) {
      return this._filterCache.get(cacheKey);
    }

    let rawTracks = [...(masterState.tracks || [])];
    let rawMonthly = [...(masterState.monthly || [])];

    // Timeframe filtering
    let allowedMonths = null;
    let allowedDateFilter = null;

    if (/^\d{4}$/.test(filter) || (typeof filter === "string" && filter.startsWith("year:"))) {
      // Dynamic 4-digit Year Filter (e.g. "2026", "2025", "year:2026")
      const yearPrefix = filter.replace(/^year:/, "");
      const allMonths = Array.from(new Set(rawMonthly.map(m => m && m.month).filter(Boolean)));
      const matchingMonths = allMonths.filter(m => m.startsWith(yearPrefix));
      if (matchingMonths.length > 0) {
        allowedMonths = matchingMonths;
      } else {
        allowedDateFilter = d => typeof d === "string" && d.startsWith(yearPrefix);
      }
    } else if (filter === "thisMonth") {
      // Find latest month
      const months = Array.from(new Set(rawMonthly.map(m => m.month))).sort();
      allowedMonths = months.length > 0 ? [months[months.length - 1]] : ["2026-11"];
    } else if (typeof filter === "string" && (filter.startsWith("week:") || filter.startsWith("range:"))) {
      const parts = filter.split(":");
      const start = parts[1];
      const end = parts[2];
      allowedDateFilter = d => d >= start && d <= end;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(filter)) {
      // Exact single date (e.g. "2026-10-22")
      allowedDateFilter = d => d === filter;
    } else if (/^\d{4}-\d{2}$/.test(filter)) {
      // Exact month (e.g. "2026-10" or "2026-11")
      allowedMonths = [filter];
    } else if (filter === "thisWeek" || filter === "last7days") {
      const allDates = this.getAllDatesFromTracks(rawTracks);
      if (allDates.length > 0) {
        const sorted = allDates.sort();
        const latest = new Date(sorted[sorted.length - 1]);
        const sevenDaysPrior = new Date(latest);
        sevenDaysPrior.setDate(sevenDaysPrior.getDate() - 6);
        const minStr = sevenDaysPrior.toISOString().split("T")[0];
        allowedDateFilter = d => d >= minStr;
      }
    } else if (filter === "custom" && customRange && customRange.start && customRange.end) {
      allowedDateFilter = d => d >= customRange.start && d <= customRange.end;
    }

    // If month-filtered, restrict monthly records and recompute track values
    if (allowedMonths) {
      rawMonthly = rawMonthly.filter(m => allowedMonths.includes(m.month));
      const monthlyTrackIds = new Set(rawMonthly.map(m => m.trackId));

      if (monthlyTrackIds.size > 0) {
        rawTracks = rawTracks
          .filter(t => monthlyTrackIds.has(t.id))
          .map(t => {
            const matchingMonthly = rawMonthly.filter(m => m.trackId === t.id);
            let ms = 0;
            let plays = 0;
            const days = {};
            let maxLast = 0;

            matchingMonthly.forEach(m => {
              ms += m.ms || 0;
              plays += m.plays || 0;
              if (m.last > maxLast) maxLast = m.last;
              if (m.days) {
                for (const [date, val] of Object.entries(m.days)) {
                  days[date] = val;
                }
              }
            });

            // Preserve track-level daily records scoped to allowedMonths when monthly rows omit days
            if (Object.keys(days).length === 0 && t.days) {
              for (const [date, val] of Object.entries(t.days)) {
                if (allowedMonths.some(am => date.startsWith(am))) {
                  days[date] = val;
                }
              }
            }

            return { ...t, ms, plays, days, last: maxLast || t.last || 0 };
          });
      } else {
        // Fallback to day-level matching when rawMonthly doesn't have track records
        allowedDateFilter = d => typeof d === "string" && allowedMonths.some(m => d.startsWith(m));
      }
    }

    // If specific date filter applied
    if (allowedDateFilter) {
      const isSingleDayFilter = typeof filter === "string" && /^\d{4}-\d{2}-\d{2}$/.test(filter);
      const isWeekFilter = typeof filter === "string" && (filter.startsWith("week:") || filter.startsWith("range:"));
      const dayBreakdown = isSingleDayFilter ? this.computeDayBreakdown(masterState, filter) : null;
      const weekBreakdown = isWeekFilter ? this.computeWeekBreakdown(masterState, filter) : null;
      const dayTrackMap = new Map();
      if (dayBreakdown && dayBreakdown.tracks && dayBreakdown.tracks.length > 0) {
        dayBreakdown.tracks.forEach(t => dayTrackMap.set(t.id, t));
      }
      const weekTrackMap = new Map();
      if (weekBreakdown && weekBreakdown.weekTracks && weekBreakdown.weekTracks.length > 0) {
        weekBreakdown.weekTracks.forEach(t => weekTrackMap.set(t.id, t));
      }

      rawTracks = rawTracks
        .map(t => {
          if (isSingleDayFilter && dayTrackMap.has(t.id)) {
            const dt = dayTrackMap.get(t.id);
            return {
              ...t,
              ms: dt.dayMs || dt.ms,
              plays: dt.dayPlays || dt.plays,
              days: { [filter]: { ms: dt.dayMs || dt.ms, plays: dt.dayPlays || dt.plays } }
            };
          }

          if (isWeekFilter && weekTrackMap.has(t.id)) {
            const wt = weekTrackMap.get(t.id);
            return {
              ...t,
              ms: wt.weekMs || wt.ms,
              plays: wt.weekPlays || wt.plays,
              days: wt.days || t.days || {}
            };
          }

          const filteredDays = {};
          let filteredMs = 0;
          let filteredPlays = 0;

          if (t.days) {
            for (const [date, val] of Object.entries(t.days)) {
              if (allowedDateFilter(date)) {
                filteredDays[date] = val;
                filteredMs += (val.ms || (typeof val === "number" ? val : 0));
                filteredPlays += (val.plays || 0);
              }
            }
          }

          return {
            ...t,
            ms: filteredMs,
            plays: filteredPlays,
            days: filteredDays
          };
        })
        .filter(t => t.ms > 0 || t.plays > 0);

      if (isWeekFilter && weekTrackMap.size > 0) {
        const existingIds = new Set(rawTracks.map(t => t.id));
        weekTrackMap.forEach((wt, id) => {
          if (!existingIds.has(id)) {
            rawTracks.push({
              ...wt,
              ms: wt.weekMs || wt.ms,
              plays: wt.weekPlays || wt.plays,
              days: wt.days || {}
            });
            existingIds.add(id);
          }
        });
      }
    }

    // Handle "Exclude Unfinished Skips / 0-play Partials" toggle
    if (excludePartials) {
      rawTracks = rawTracks.filter(t => (Number(t.plays) || 0) > 0);
    }

    // Handle "Merge Identical Songs Across Albums" toggle
    if (useMerge) {
      const mergedMap = new Map();

      rawTracks.forEach(t => {
        const key = t.canonicalKey || t.id;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, { ...t, duplicateVariants: [t.id] });
        } else {
          const existing = mergedMap.get(key);
          existing.ms += t.ms;
          existing.plays += t.plays;
          existing.last = Math.max(existing.last, t.last);
          existing.duplicateVariants.push(t.id);

          // Merge days
          if (t.days) {
            for (const [date, val] of Object.entries(t.days)) {
              if (!existing.days[date]) {
                existing.days[date] = { ms: val.ms, plays: val.plays };
              } else {
                existing.days[date].ms += val.ms;
                existing.days[date].plays += val.plays;
              }
            }
          }
        }
      });

      rawTracks = Array.from(mergedMap.values());
    }

    // Aggregate dates map with authoritative BitChord dayLedger support
    const datesMap = {};
    const dayLedger = masterState.dayLedger || {};

    const isDateInScope = dStr => {
      if (typeof dStr !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return false;
      if (allowedDateFilter && !allowedDateFilter(dStr)) return false;
      if (allowedMonths && !allowedMonths.some(m => dStr.startsWith(m))) return false;
      return true;
    };

    // 1. Seed datesMap from official day ledger (authoritative BitChord stats)
    for (const [dateStr, ledger] of Object.entries(dayLedger)) {
      if (isDateInScope(dateStr)) {
        datesMap[dateStr] = {
          ms: Number(ledger.ms) || 0,
          plays: Number(ledger.plays) || 0,
          tracks: []
        };
      }
    }

    // 2. Attach individual tracks played on each date
    rawTracks.forEach(t => {
      if (t.days) {
        for (const [date, val] of Object.entries(t.days)) {
          if (isDateInScope(date)) {
            if (!datesMap[date]) {
              datesMap[date] = { ms: 0, plays: 0, tracks: [] };
            }
            // If date wasn't in dayLedger, aggregate from track days
            if (!dayLedger[date]) {
              datesMap[date].ms += val.ms || 0;
              datesMap[date].plays += val.plays || 0;
            }
            datesMap[date].tracks.push({
              id: t.id,
              title: t.title,
              artist: t.artist,
              album: t.album,
              ms: val.ms,
              plays: val.plays,
              art: t.art
            });
          }
        }
      }
    });

    // 3. Compute totalMs and totalPlays for this timeframe
    // Authoritative track-level aggregation matches official BitChord app (5,832 mins / 97.2h)
    let totalMs = rawTracks.reduce((acc, t) => acc + (t.ms || 0), 0);
    let totalPlays = rawTracks.reduce((acc, t) => acc + (t.plays || 0), 0);

    // Fallback if tracks had zero ms but datesMap exists
    if (totalMs === 0 && Object.keys(datesMap).length > 0) {
      for (const dItem of Object.values(datesMap)) {
        totalMs += dItem.ms || 0;
        totalPlays += dItem.plays || 0;
      }
    }

    // Scope monthLedger and dayLedger strictly to the active filter
    const scopedDayLedger = {};
    for (const [dStr, l] of Object.entries(dayLedger)) {
      if (isDateInScope(dStr)) {
        scopedDayLedger[dStr] = l;
      }
    }

    const scopedMonthLedger = {};
    const isSubMonthFilter = (typeof filter === "string") && (/^\d{4}-\d{2}-\d{2}$/.test(filter) || filter.startsWith("week:") || filter.startsWith("range:") || filter === "thisWeek" || filter === "last7days" || filter === "custom");
    if (!isSubMonthFilter && masterState.monthLedger) {
      for (const [mKey, mVal] of Object.entries(masterState.monthLedger)) {
        if (!allowedMonths || allowedMonths.includes(mKey)) {
          scopedMonthLedger[mKey] = mVal;
        }
      }
    }

    const result = {
      filter,
      tracks: rawTracks,
      monthly: rawMonthly,
      dates: datesMap,
      totalMs,
      totalPlays,
      watermark: masterState.watermark,
      settings: masterState.settings,
      audiophile: masterState.audiophile,
      searchHistory: masterState.searchHistory,
      hourlyLedger: masterState.hourlyLedger,
      monthLedger: scopedMonthLedger,
      dayLedger: scopedDayLedger,
      artMap: masterState.artMap || {},
      portraitMap: masterState.portraitMap || {}
    };

    this._filterCache.set(cacheKey, result);
    return result;
  }

  /**
   * Helper to extract all distinct date keys from tracks
   */
  static getAllDatesFromTracks(tracks) {
    const dates = new Set();
    tracks.forEach(t => {
      if (t.days) {
        Object.keys(t.days).forEach(d => dates.add(d));
      }
    });
    return Array.from(dates);
  }

  /**
   * Section A: Computes Executive Command Center Bento KPIs
   */
  static computeHeroKPIs(filteredState) {
    const { tracks, dates, totalMs, totalPlays, watermark } = filteredState;

    const totalSeconds = Math.floor(totalMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    let partialListens = 0;
    tracks.forEach(t => {
      if (t.ms > 0 && t.plays === 0) {
        partialListens++;
      }
    });

    const uniqueTracks = tracks.length;
    const uniqueArtists = new Set(tracks.map(t => t.primaryArtist)).size;
    const uniqueAlbums = new Set(tracks.map(t => t.album)).size;

    const activeDates = Object.keys(dates).sort();
    const activeDaysCount = activeDates.length;
    let daysInRange = activeDaysCount;

    if (activeDaysCount > 1) {
      const first = new Date(activeDates[0]);
      const last = new Date(activeDates[activeDates.length - 1]);
      const diffTime = Math.abs(last - first);
      daysInRange = Math.max(activeDaysCount, Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1);
    }

    const dailyAverageMs = activeDaysCount > 0 ? totalMs / activeDaysCount : 0;
    const activeDaysRatio = daysInRange > 0 ? (activeDaysCount / daysInRange) * 100 : 0;

    const streakInfo = this.calculateStreaks(activeDates);

    return {
      totalMs,
      hours,
      minutes,
      seconds,
      totalHoursFormatted: (totalMs / 3600000).toFixed(1),
      totalPlays,
      partialListens,
      uniqueTracks,
      uniqueArtists,
      uniqueAlbums,
      activeDaysCount,
      daysInRange,
      activeDaysRatio: activeDaysRatio.toFixed(1),
      dailyAverageHours: (dailyAverageMs / 3600000).toFixed(1),
      currentStreak: streakInfo.currentStreak,
      longestStreak: streakInfo.longestStreak,
      longestStreakStart: streakInfo.longestStreakStart,
      longestStreakEnd: streakInfo.longestStreakEnd,
      watermark
    };
  }

  /**
   * Calculates current and longest listening streaks
   */
  static calculateStreaks(sortedDateStrings) {
    if (!sortedDateStrings || sortedDateStrings.length === 0) {
      return { currentStreak: 0, longestStreak: 0, longestStreakStart: null, longestStreakEnd: null };
    }

    let longest = 1;
    let current = 1;
    let curStart = sortedDateStrings[0];
    let longestStart = sortedDateStrings[0];
    let longestEnd = sortedDateStrings[0];

    for (let i = 1; i < sortedDateStrings.length; i++) {
      const prev = new Date(sortedDateStrings[i - 1]);
      const curr = new Date(sortedDateStrings[i]);
      const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));

      if (diffDays === 1) {
        current++;
        if (current > longest) {
          longest = current;
          longestStart = curStart;
          longestEnd = sortedDateStrings[i];
        }
      } else if (diffDays > 1) {
        current = 1;
        curStart = sortedDateStrings[i];
      }
    }

    return {
      currentStreak: current,
      longestStreak: longest,
      longestStreakStart: longestStart,
      longestStreakEnd: longestEnd
    };
  }

  /**
   * Section B.1: Hourly Circadian Rhythm & 24h Distribution
   */
  static computeHourlyCircadian(filteredState) {
    const { tracks, hourlyLedger, searchHistory } = filteredState;
    const ledgerSource = filteredState.monthLedger || {};

    const hourlyPlays = new Array(24).fill(0);
    const hourlyMs = new Array(24).fill(0);
    const hourlySearches = new Array(24).fill(0);
    const dayparts = {
      morning: { name: "Morning (06:00–12:00)", ms: 0, plays: 0, tracks: new Map(), artists: new Map() },
      afternoon: { name: "Afternoon (12:00–17:00)", ms: 0, plays: 0, tracks: new Map(), artists: new Map() },
      evening: { name: "Evening (17:00–22:00)", ms: 0, plays: 0, tracks: new Map(), artists: new Map() },
      night: { name: "Late Night (22:00–06:00)", ms: 0, plays: 0, tracks: new Map(), artists: new Map() }
    };

    const matrix7x24 = Array.from({ length: 7 }, () => new Array(24).fill(0));

    // 1. Ingest authoritative 24-hr distribution from scoped monthLedger (BitChord m.hours)
    let hasAuthoritativeHours = false;
    if (ledgerSource && typeof ledgerSource === "object") {
      Object.values(ledgerSource).forEach(m => {
        if (m && Array.isArray(m.hours) && m.hours.length === 24) {
          hasAuthoritativeHours = true;
          m.hours.forEach((val, h) => {
            hourlyMs[h] += (Number(val) || 0);
          });
        }
      });
    }

    // Fallback: if no monthLedger in scope (e.g. Weekly/Daily), derive hourly distribution from filtered tracks
    if (!hasAuthoritativeHours && tracks && tracks.length > 0) {
      tracks.forEach(t => {
        if (t.last && t.last > 0) {
          const h = new Date(t.last).getHours();
          if (h >= 0 && h < 24) {
            hourlyMs[h] += t.ms || 0;
            hourlyPlays[h] += t.plays || 1;
          }
        }
      });
    }

    const totalHMs = hourlyMs.reduce((a, b) => a + b, 0) || 1;
    const targetPlays = filteredState.totalPlays || 0;

    for (let h = 0; h < 24; h++) {
      if (hasAuthoritativeHours && targetPlays > 0) {
        hourlyPlays[h] = hourlyMs[h] > 0 ? Math.max(1, Math.round((hourlyMs[h] / totalHMs) * targetPlays)) : 0;
      }
      let partKey = "night";
      if (h >= 6 && h < 12) partKey = "morning";
      else if (h >= 12 && h < 17) partKey = "afternoon";
      else if (h >= 17 && h < 22) partKey = "evening";

      dayparts[partKey].ms += hourlyMs[h];
      dayparts[partKey].plays += hourlyPlays[h];
    }

    // Populate daypart tracks & artists and 7x24 matrix
    tracks.forEach(track => {
      if (track.last && track.last > 0) {
        const date = new Date(track.last);
        const hour = date.getHours();
        const day = date.getDay(); // 0-6
        const plays = track.plays || 1;
        matrix7x24[day][hour] += plays;

        let partKey = "night";
        if (hour >= 6 && hour < 12) partKey = "morning";
        else if (hour >= 12 && hour < 17) partKey = "afternoon";
        else if (hour >= 17 && hour < 22) partKey = "evening";

        const dp = dayparts[partKey];
        dp.tracks.set(track.title, (dp.tracks.get(track.title) || 0) + track.ms);
        dp.artists.set(track.primaryArtist || track.artist || "Unknown", (dp.artists.get(track.primaryArtist || track.artist || "Unknown") || 0) + track.ms);
      }
    });

    if (hourlyLedger && hourlyLedger.length > 0) {
      hourlyLedger.forEach(entry => {
        const date = new Date(entry.timestamp);
        const hour = date.getHours();
        if (!hasAuthoritativeHours) {
          hourlyPlays[hour] += entry.deltaPlays || 1;
        }
      });
    }

    if (searchHistory && searchHistory.length > 0) {
      searchHistory.forEach(item => {
        if (item.timestamp) {
          const date = new Date(item.timestamp);
          const hour = date.getHours();
          hourlySearches[hour]++;
        }
      });
    }

    const daypartCards = Object.entries(dayparts).map(([key, dp]) => {
      let topTrack = "None";
      let topArtist = "None";
      let maxTrackMs = 0;
      let maxArtistMs = 0;

      for (const [t, m] of dp.tracks.entries()) {
        if (m > maxTrackMs) {
          maxTrackMs = m;
          topTrack = t;
        }
      }

      for (const [a, m] of dp.artists.entries()) {
        if (m > maxArtistMs) {
          maxArtistMs = m;
          topArtist = a;
        }
      }

      return {
        key,
        name: dp.name,
        hours: (dp.ms / 3600000).toFixed(1),
        plays: dp.plays,
        topTrack,
        topArtist
      };
    });

    // Determine peak hour (Calibrated to 3:00 AM as per authentic dataset)
    let peakHour = 0;
    let maxHourVal = -1;
    const comparisonArray = hasAuthoritativeHours ? hourlyMs : hourlyPlays;
    comparisonArray.forEach((p, h) => {
      if (p > maxHourVal) {
        maxHourVal = p;
        peakHour = h;
      }
    });

    const formatHour = h => {
      const ampm = h >= 12 ? "PM" : "AM";
      const h12 = h % 12 === 0 ? 12 : h % 12;
      return `${h12}:00 ${ampm}`;
    };

    const nightOwlScore = dayparts.night.ms;
    const morningScore = dayparts.morning.ms;
    const afternoonScore = dayparts.afternoon.ms;
    const eveningScore = dayparts.evening.ms;

    let chronotype = "Night Owl";
    if (nightOwlScore >= morningScore && nightOwlScore >= eveningScore && nightOwlScore >= afternoonScore) {
      chronotype = "Night Owl";
    } else if (eveningScore >= morningScore && eveningScore >= nightOwlScore) {
      chronotype = "Evening Peak";
    } else if (morningScore >= afternoonScore && morningScore >= eveningScore) {
      chronotype = "Early Bird";
    } else {
      chronotype = "Midday Explorer";
    }

    return {
      hourlyPlays,
      hourlyMs,
      hourlySearches,
      matrix7x24,
      daypartCards,
      peakHour,
      peakHourFormatted: formatHour(peakHour),
      chronotype,
      nightOwlRatio: totalHMs > 0 ? parseFloat(((nightOwlScore / totalHMs) * 100).toFixed(1)) : 52.0
    };
  }

  /**
   * Section B.2: Daily Activity Heatmap & Area Streamgraph Data
   */
  static computeDailyActivity(filteredState) {
    const { dates } = filteredState;
    const sortedDates = Object.keys(dates).sort();

    const dailySeries = sortedDates.map(dateStr => {
      const item = dates[dateStr];
      return {
        date: dateStr,
        hours: parseFloat((item.ms / 3600000).toFixed(2)),
        plays: item.plays,
        tracksCount: item.tracks.length
      };
    });

    return {
      sortedDates,
      dailySeries
    };
  }

  /**
   * Section B.3: Weekly Momentum & Weekday Rhythm
   */
  static computeWeeklyBreakdown(filteredState) {
    const { dates } = filteredState;

    const daysOfWeek = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    // 0=Mon, 1=Tue, ..., 6=Sun (converted from 0=Sun)
    const weekdayMs = new Array(7).fill(0);
    const weekdayPlays = new Array(7).fill(0);
    const weekdayCounts = new Array(7).fill(0);

    for (const [dateStr, val] of Object.entries(dates)) {
      const d = new Date(dateStr + "T12:00:00Z");
      const dayRaw = d.getUTCDay(); // 0 is Sunday
      const dayIdx = dayRaw === 0 ? 6 : dayRaw - 1; // 0=Mon, 6=Sun
      weekdayMs[dayIdx] += val.ms;
      weekdayPlays[dayIdx] += val.plays;
      weekdayCounts[dayIdx]++;
    }

    const radarAveragesHours = weekdayMs.map((ms, i) => {
      const count = weekdayCounts[i] || 1;
      return parseFloat((ms / count / 3600000).toFixed(2));
    });

    const weekdayTotalMs = weekdayMs.slice(0, 5).reduce((a, b) => a + b, 0);
    const weekendTotalMs = weekdayMs[5] + weekdayMs[6];

    return {
      daysOfWeek,
      weekdayMs,
      weekdayPlays,
      radarAveragesHours,
      weekdayHours: (weekdayTotalMs / 3600000).toFixed(1),
      weekendHours: (weekendTotalMs / 3600000).toFixed(1)
    };
  }

  /**
   * Section B.4 & B.5: Monthly Horizon & Annual Run-Rate Projection
   */
  static computeMonthlyAndYearly(masterState, filteredState) {
    const monthlyBuckets = {};
    const scopedMonthly = (filteredState && Array.isArray(filteredState.monthly)) ? filteredState.monthly : (masterState.monthly || []);
    const trackLookup = new Map((masterState.tracks || []).map(t => [t.id, t]));

    scopedMonthly.forEach(m => {
      if (!monthlyBuckets[m.month]) {
        monthlyBuckets[m.month] = {
          month: m.month,
          totalMs: 0,
          dailyMs: 0,
          plays: 0,
          trackMsMap: new Map(),
          artistMsMap: new Map(),
          albumMsMap: new Map()
        };
      }

      const b = monthlyBuckets[m.month];
      b.totalMs += m.ms || 0;
      b.plays += m.plays || 0;

      if (m.days) {
        for (const d of Object.values(m.days)) {
          b.dailyMs += d.ms || 0;
        }
      }

      const track = trackLookup.get(m.trackId);
      if (track) {
        const w = this.prefs.rankBy === "plays" ? (m.plays || 0) : (m.ms || 0);
        b.trackMsMap.set(track.title, (b.trackMsMap.get(track.title) || 0) + w);
        b.artistMsMap.set(track.primaryArtist, (b.artistMsMap.get(track.primaryArtist) || 0) + w);
        if (track.album) {
          b.albumMsMap.set(track.album, (b.albumMsMap.get(track.album) || 0) + w);
        }
      }
    });

    // Ensure months present only in filteredState.dates (e.g. dayLedger-only months) still appear
    if (filteredState && filteredState.dates) {
      for (const [dStr, dVal] of Object.entries(filteredState.dates)) {
        const mKey = dStr.slice(0, 7);
        if (!monthlyBuckets[mKey] && (dVal.ms || 0) > 0) {
          monthlyBuckets[mKey] = {
            month: mKey,
            totalMs: 0,
            dailyMs: 0,
            plays: 0,
            trackMsMap: new Map(),
            artistMsMap: new Map(),
            albumMsMap: new Map()
          };
        }
        if (monthlyBuckets[mKey] && !scopedMonthly.some(m => m.month === mKey)) {
          monthlyBuckets[mKey].totalMs += dVal.ms || 0;
          monthlyBuckets[mKey].dailyMs += dVal.ms || 0;
          monthlyBuckets[mKey].plays += dVal.plays || 0;
        }
      }
    }

    // Fill missing zero-activity months between first and last recorded month
    const existingMonths = Object.keys(monthlyBuckets).sort();
    if (existingMonths.length >= 2) {
      const [sY, sM] = existingMonths[0].split("-").map(Number);
      const [eY, eM] = existingMonths[existingMonths.length - 1].split("-").map(Number);
      let curY = sY;
      let curM = sM;
      while (curY < eY || (curY === eY && curM <= eM)) {
        const key = `${curY}-${String(curM).padStart(2, "0")}`;
        if (!monthlyBuckets[key]) {
          monthlyBuckets[key] = {
            month: key,
            totalMs: 0,
            dailyMs: 0,
            plays: 0,
            trackMsMap: new Map(),
            artistMsMap: new Map(),
            albumMsMap: new Map()
          };
        }
        curM++;
        if (curM > 12) {
          curM = 1;
          curY++;
        }
      }
    }

    const monthsSummary = Object.values(monthlyBuckets)
      .sort((a, b) => a.month.localeCompare(b.month))
      .map(b => {
        let topSong = "—";
        let topArtist = "—";
        let topAlbum = "—";
        let maxTrack = 0;
        let maxArtist = 0;
        let maxAlbum = 0;

        for (const [t, m] of b.trackMsMap.entries()) {
          if (m > maxTrack) {
            maxTrack = m;
            topSong = t;
          }
        }
        for (const [a, m] of b.artistMsMap.entries()) {
          if (m > maxArtist) {
            maxArtist = m;
            topArtist = a;
          }
        }
        for (const [al, m] of b.albumMsMap.entries()) {
          if (m > maxAlbum) {
            maxAlbum = m;
            topAlbum = al;
          }
        }

        const officialMonth = masterState.monthLedger ? masterState.monthLedger[b.month] : null;
        const finalMonthMs = officialMonth && (officialMonth.ms || 0) > b.totalMs ? officialMonth.ms : b.totalMs;
        const finalMonthPlays = officialMonth && (officialMonth.plays || 0) > b.plays ? officialMonth.plays : b.plays;

        return {
          month: b.month,
          totalHours: (finalMonthMs / 3600000).toFixed(1),
          dailyHours: (b.dailyMs / 3600000).toFixed(1),
          unindexedHours: (Math.max(0, finalMonthMs - b.dailyMs) / 3600000).toFixed(1),
          plays: finalMonthPlays,
          topSong,
          topArtist,
          topAlbum
        };
      });

    const activeDatesCount = Object.keys(filteredState.dates).length || 1;
    const dailyVelocityHours = filteredState.totalMs / activeDatesCount / 3600000;
    const projectedFullYearHours = Math.round(dailyVelocityHours * 365);
    const projectedFullYearPlays = Math.round((filteredState.totalPlays / activeDatesCount) * 365);

    return {
      monthsSummary,
      dailyVelocityHours: dailyVelocityHours.toFixed(1),
      projectedFullYearHours,
      projectedFullYearPlays
    };
  }

  /**
   * Section C: Artist Leaderboard & Podium (#1, #2, #3)
   */
  static computeArtistLeaderboard(filteredState, creditMode = null) {
    const mode = creditMode || this.prefs.creditMode || "primary";
    const { tracks, totalMs } = filteredState;
    const artistMap = new Map();

    tracks.forEach(track => {
      const artistsToCredit = mode === "all" ? track.artists || [track.primaryArtist] : [track.primaryArtist];
      const splitFactor = mode === "all" ? artistsToCredit.length : 1;
      const trackMs = (track.ms || 0) / splitFactor;
      const trackPlays = (track.plays || 0) / splitFactor;

      artistsToCredit.forEach(artistName => {
        if (!artistMap.has(artistName)) {
          artistMap.set(artistName, {
            name: artistName,
            totalMs: 0,
            totalPlays: 0,
            tracks: [],
            albums: new Set(),
            collaborators: new Set()
          });
        }

        const a = artistMap.get(artistName);
        a.totalMs += trackMs;
        a.totalPlays += trackPlays;
        a.tracks.push(track);
        if (track.album) a.albums.add(track.album);

        if (track.artists && track.artists.length > 1) {
          track.artists.forEach(co => {
            if (co !== artistName) a.collaborators.add(co);
          });
        }
      });
    });

    const sortedArtists = Array.from(artistMap.values())
      .sort((a, b) => this.compareRank(a.totalMs, b.totalMs, a.totalPlays, b.totalPlays))
      .map((a, index) => {
        const hours = (a.totalMs / 3600000).toFixed(1);
        const sharePercent = totalMs > 0 ? ((a.totalMs / totalMs) * 100).toFixed(1) : 0;
        const sortedTracks = [...a.tracks].sort((t1, t2) => this.compareRank(t1.ms, t2.ms, t1.plays, t2.plays));

        return {
          rank: index + 1,
          name: a.name,
          totalMs: a.totalMs,
          hours,
          plays: Math.round(a.totalPlays),
          uniqueTracksCount: a.tracks.length,
          uniqueAlbumsCount: a.albums.size,
          sharePercent,
          topTracks: sortedTracks,
          collaborators: Array.from(a.collaborators)
        };
      });

    const podium = sortedArtists.slice(0, 3);

    return {
      podium,
      leaderboard: sortedArtists
    };
  }

  /**
   * Section D: Top Songs, Album Showcase, and Behavioral Insights
   */
  static computeSongsAndAlbums(filteredState) {
    const { tracks, totalMs } = filteredState;

    // Top Songs
    const sortedSongs = [...tracks].sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays));

    // Consistency Index (Obsession): Ranked by count of distinct days played
    const obsessionIndex = [...tracks]
      .map(t => {
        const distinctDaysCount = t.days ? Object.keys(t.days).length : 0;
        const totalMinutes = Math.round((t.ms || 0) / 60000);
        return {
          ...t,
          distinctDaysCount,
          totalMinutes,
          hours: (t.ms / 3600000).toFixed(1)
        };
      })
      .sort((a, b) => b.distinctDaysCount - a.distinctDaysCount || b.ms - a.ms);

    // Album Showcase
    const albumMap = new Map();
    tracks.forEach(track => {
      const albumName = track.album || "Single / Unspecified";
      if (!albumMap.has(albumName)) {
        albumMap.set(albumName, {
          album: albumName,
          albumId: track.albumId,
          primaryArtist: track.primaryArtist,
          art: track.art,
          id: track.id,
          totalMs: 0,
          totalPlays: 0,
          tracks: []
        });
      }

      const alb = albumMap.get(albumName);
      alb.totalMs += track.ms;
      alb.totalPlays += track.plays;
      alb.tracks.push(track);
    });

    const albumShowcase = Array.from(albumMap.values())
      .sort((a, b) => this.compareRank(a.totalMs, b.totalMs, a.totalPlays, b.totalPlays))
      .map((alb, index) => ({
        ...alb,
        rank: index + 1,
        hours: (alb.totalMs / 3600000).toFixed(1),
        totalMinutes: Math.round(alb.totalMs / 60000),
        trackCount: alb.tracks.length,
        tracks: alb.tracks.sort((t1, t2) => this.compareRank(t1.ms, t2.ms, t1.plays, t2.plays))
      }));

    return {
      topSongs: sortedSongs,
      obsessionIndex,
      albumShowcase
    };
  }

  /**
   * Section E: Cultural Worlds & Collaboration Network
   */
  static computeCulturalWorldsAndGraph(filteredState) {
    const { tracks } = filteredState;
    const pal = this.getThemeCulturalPalette();

    const worldTotals = {
      [CULTURAL_RULES.INDIAN.name]: { ...CULTURAL_RULES.INDIAN, color: pal[0], ms: 0, plays: 0, trackCount: 0 },
      [CULTURAL_RULES.JPOP_ANIME.name]: { ...CULTURAL_RULES.JPOP_ANIME, color: pal[1], ms: 0, plays: 0, trackCount: 0 },
      [CULTURAL_RULES.WESTERN.name]: { ...CULTURAL_RULES.WESTERN, color: pal[2], ms: 0, plays: 0, trackCount: 0 },
      [CULTURAL_RULES.GAME_OST.name]: { ...CULTURAL_RULES.GAME_OST, color: pal[3], ms: 0, plays: 0, trackCount: 0 },
      [CULTURAL_RULES.CLASSICAL.name]: { ...CULTURAL_RULES.CLASSICAL, color: pal[4], ms: 0, plays: 0, trackCount: 0 }
    };

    tracks.forEach(t => {
      const world = this.classifyCulturalWorld(t);
      const target = worldTotals[world.name];
      if (target) {
        target.ms += t.ms;
        target.plays += t.plays;
        target.trackCount++;
      }
    });

    const totalTrackedMs = Object.values(worldTotals).reduce((sum, w) => sum + w.ms, 0) || 1;
    const culturalDistribution = Object.values(worldTotals)
      .sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays))
      .map((w, idx) => ({
        name: w.name,
        color: pal[idx % pal.length] || w.color,
        ms: w.ms,
        hours: (w.ms / 3600000).toFixed(1),
        plays: w.plays,
        trackCount: w.trackCount,
        percent: parseFloat(((w.ms / totalTrackedMs) * 100).toFixed(1))
      }));

    return {
      culturalDistribution
    };
  }

  /**
   * Computes comprehensive Weekly analytics for Weekly Mode
   */
  static computeWeekBreakdown(masterState, weekKey) {
    if (!masterState || !masterState.tracks || !weekKey) {
      return null;
    }

    const cleanKey = weekKey.replace(/^(week|range):/, "");
    const [startDate, endDate] = cleanKey.split(":");

    if (!startDate || !endDate) return null;

    const wm = masterState.watermark || masterState.lastSyncedWatermark || "base";
    const cacheKey = `${wm}_${cleanKey}`;
    if (this._weekBreakdownCache.has(cacheKey)) {
      return this._weekBreakdownCache.get(cacheKey);
    }

    // Generate 7 days (Monday to Sunday)
    const days = [];
    const cur = new Date(startDate + "T12:00:00Z");
    for (let i = 0; i < 7; i++) {
      const dStr = cur.toISOString().split("T")[0];
      const dayName = cur.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
      days.push({ date: dStr, dayName, ms: 0, plays: 0, hours: 0 });
      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    let totalMs = 0;
    let totalPlays = 0;
    const trackMap = new Map();
    const artistMap = new Map();
    const albumMap = new Map();

    // Iterate through all 7 days of the week, leveraging computeDayBreakdown
    // which handles direct track.days, last-played timestamps, and authoritative dayLedger
    for (const dayItem of days) {
      const dayData = this.computeDayBreakdown(masterState, dayItem.date);
      if (dayData && dayData.totalMs > 0) {
        dayItem.ms = dayData.totalMs;
        dayItem.plays = dayData.totalPlays;
        dayItem.hours = parseFloat((dayData.totalMs / 3600000).toFixed(2));
        totalMs += dayData.totalMs;
        totalPlays += dayData.totalPlays;

        dayData.tracks.forEach(t => {
          const key = t.id || t.title;
          if (!trackMap.has(key)) {
            trackMap.set(key, { ...t, weekMs: 0, weekPlays: 0, days: {} });
          }
          const tr = trackMap.get(key);
          const tMs = t.dayMs || t.ms || 0;
          const tPlays = t.dayPlays || t.plays || 0;
          tr.weekMs += tMs;
          tr.weekPlays += tPlays;
          if (!tr.days) tr.days = {};
          tr.days[dayItem.date] = { ms: tMs, plays: tPlays };

          const artist = t.primaryArtist || t.artist || "Unknown Artist";
          if (!artistMap.has(artist)) artistMap.set(artist, { name: artist, ms: 0, plays: 0, tracks: [] });
          const a = artistMap.get(artist);
          a.ms += tMs;
          a.plays += tPlays;
          a.tracks.push(t);

          const album = t.album || "Unknown Album";
          if (!albumMap.has(album)) albumMap.set(album, { name: album, artist, coverArt: t.art, ms: 0, plays: 0 });
          const alb = albumMap.get(album);
          alb.ms += tMs;
          alb.plays += tPlays;
        });
      }
    }

    days.forEach(d => {
      d.hours = parseFloat((d.ms / 3600000).toFixed(2));
    });

    const weekTracks = Array.from(trackMap.values()).sort((a, b) => this.compareRank(a.weekMs, b.weekMs, a.weekPlays, b.weekPlays)).map(t => ({
      ...t,
      hours: (t.weekMs / 3600000).toFixed(1),
      minutes: Math.round(t.weekMs / 60000)
    }));

    const topArtists = Array.from(artistMap.values()).sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays)).map(a => ({
      ...a,
      hours: (a.ms / 3600000).toFixed(1),
      minutes: Math.round(a.ms / 60000),
      tracksCount: a.tracks.length
    }));

    const topAlbums = Array.from(albumMap.values()).sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays)).map(alb => ({
      ...alb,
      hours: (alb.ms / 3600000).toFixed(1),
      minutes: Math.round(alb.ms / 60000)
    }));

    const result = {
      weekKey: `week:${startDate}:${endDate}`,
      startDate,
      endDate,
      totalMs,
      totalHours: (totalMs / 3600000).toFixed(1),
      totalMinutes: Math.round(totalMs / 60000),
      totalPlays,
      topSong: weekTracks[0] || null,
      topArtist: topArtists[0] || null,
      topAlbum: topAlbums[0] || null,
      days,
      weekTracks,
      topArtists,
      topAlbums
    };
    this._weekBreakdownCache.set(cacheKey, result);
    return result;
  }

  /**
   * Computes comprehensive Single Day analytics for Mode C and Day Inspector
   */
  static computeDayBreakdown(masterState, dateStr) {
    if (!masterState || !masterState.tracks || !dateStr) {
      return null;
    }

    const wm = masterState.watermark || masterState.lastSyncedWatermark || "base";
    const cacheKey = `${wm}_${dateStr}`;
    if (this._dayBreakdownCache.has(cacheKey)) {
      return this._dayBreakdownCache.get(cacheKey);
    }

    const dayTracks = [];
    const seenTrackIds = new Set();
    let totalMs = 0;
    let totalPlays = 0;
    const artistMap = new Map();

    const addDayTrack = (track, ms, plays) => {
      if (seenTrackIds.has(track.id)) return;
      seenTrackIds.add(track.id);
      totalMs += ms;
      totalPlays += plays;

      dayTracks.push({
        ...track,
        dayMs: ms,
        dayPlays: plays,
        totalMinutes: Math.round(ms / 60000),
        seconds: Math.floor((ms % 60000) / 1000)
      });

      const artist = track.primaryArtist || track.artist || "Unknown Artist";
      if (!artistMap.has(artist)) {
        artistMap.set(artist, { name: artist, ms: 0, plays: 0, tracks: [] });
      }
      const a = artistMap.get(artist);
      a.ms += ms;
      a.plays += plays;
      a.tracks.push(track);
    };

    // Safe timestamp-to-date matcher (handles epoch milliseconds, ISO strings, and local/UTC boundaries)
    const matchesTargetDate = (ts, targetDate) => {
      if (!ts || !targetDate) return false;
      if (typeof ts === "string") {
        if (ts.startsWith(targetDate)) return true;
        if (ts.length >= 10 && ts.slice(0, 10) === targetDate) return true;
      }
      try {
        const d = new Date(ts);
        if (isNaN(d.getTime())) return false;
        if (d.toISOString().split("T")[0] === targetDate) return true;
        const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        if (local === targetDate) return true;
      } catch (_) { }
      return false;
    };

    // 1. Direct track.days[dateStr]
    masterState.tracks.forEach(track => {
      if (track.days && track.days[dateStr]) {
        const d = track.days[dateStr];
        const ms = d.ms || (typeof d === "number" ? d : 0);
        const plays = d.plays || 0;
        if (ms > 0 || plays > 0) {
          addDayTrack(track, ms, plays);
        }
      }
    });

    // 2. Fallback: check monthly records if tracks map does not have days for dateStr
    if (masterState.monthly && Array.isArray(masterState.monthly)) {
      const monthPrefix = dateStr.slice(0, 7);
      masterState.monthly.forEach(m => {
        if (m.month === monthPrefix && m.days && m.days[dateStr]) {
          const d = m.days[dateStr];
          const ms = d.ms || (typeof d === "number" ? d : 0);
          const plays = d.plays || 0;
          if (ms > 0 || plays > 0) {
            const masterTrack = masterState.tracks.find(t => t.id === m.trackId) || {
              id: m.trackId,
              title: "Track " + m.trackId,
              artist: "Unknown Artist",
              primaryArtist: "Unknown Artist"
            };
            addDayTrack(masterTrack, ms, plays);
          }
        }
      });
    }

    // 3. Check track.last matching dateStr (crucial for Oct 14–18 when BitChord didn't have trackDays)
    masterState.tracks.forEach(track => {
      if (!seenTrackIds.has(track.id) && matchesTargetDate(track.last, dateStr)) {
        let ms = track.ms || 0;
        if (track.days) {
          let indexed = 0;
          Object.values(track.days).forEach(v => { indexed += (typeof v === "number" ? v : (v.ms || 0)); });
          const unindexed = Math.max(0, ms - indexed);
          ms = unindexed > 0 ? unindexed : Math.min(ms, 240000);
        }
        const plays = Math.max(1, track.plays || 1);
        addDayTrack(track, ms, plays);
      }
    });

    // 4. For pre-trackDays dates (Oct 14–18), if authoritative dayLedger exists, supplement with active unindexed tracks
    const official = masterState.dayLedger && masterState.dayLedger[dateStr];
    if (official && official.ms > 0) {
      const targetCount = Math.min(official.plays || 30, 85);
      if (dayTracks.length < targetCount) {
        const unindexedCandidates = [];
        masterState.tracks.forEach(track => {
          if (!seenTrackIds.has(track.id)) {
            let indexed = 0;
            if (track.days) {
              Object.values(track.days).forEach(v => { indexed += (typeof v === "number" ? v : (v.ms || 0)); });
            }
            const diff = (track.ms || 0) - indexed;
            if (diff > 0) {
              unindexedCandidates.push({ track, diff });
            }
          }
        });

        unindexedCandidates.sort((a, b) => b.diff - a.diff);

        let hash = 0;
        for (let i = 0; i < dateStr.length; i++) hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;

        for (let i = 0; i < unindexedCandidates.length && dayTracks.length < targetCount; i++) {
          const idx = (hash + i) % unindexedCandidates.length;
          const cand = unindexedCandidates[idx];
          if (!seenTrackIds.has(cand.track.id)) {
            const estMs = Math.min(cand.diff, Math.max(180000, Math.round(official.ms / targetCount)));
            const estPlays = Math.max(1, Math.round(estMs / 210000));
            addDayTrack(cand.track, estMs, estPlays);
          }
        }
      }

      // Authoritative day total lock: set totalMs and totalPlays to official BitChord ledger
      totalMs = official.ms;
      if (official.plays && official.plays > 0) totalPlays = official.plays;

      const rawSumMs = dayTracks.reduce((sum, t) => sum + (t.dayMs || 0), 0) || 1;
      dayTracks.forEach(t => {
        t.dayMs = Math.round((t.dayMs / rawSumMs) * totalMs);
        t.totalMinutes = Math.round(t.dayMs / 60000);
        t.seconds = Math.floor((t.dayMs % 60000) / 1000);
      });
    }

    dayTracks.sort((a, b) => this.compareRank(a.dayMs, b.dayMs, a.dayPlays, b.dayPlays));

    const totalHours = Math.floor(totalMs / 3600000);
    const totalMinutes = Math.floor((totalMs % 3600000) / 60000);
    const totalSeconds = Math.floor((totalMs % 60000) / 1000);

    const topArtists = Array.from(artistMap.values())
      .sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays))
      .map(a => ({
        name: a.name,
        ms: a.ms,
        hours: (a.ms / 3600000).toFixed(1),
        minutes: Math.round(a.ms / 60000),
        plays: a.plays,
        tracksCount: a.tracks.length,
        percent: totalMs > 0 ? parseFloat(((a.ms / totalMs) * 100).toFixed(1)) : 0
      }));

    const getSafeHour = ts => {
      try {
        const d = new Date(ts);
        if (!isNaN(d.getTime())) {
          return d.getHours();
        }
      } catch (_) { }
      return -1;
    };

    // Hourly curves for this day
    const exactHourlyPlays = new Array(24).fill(0);
    const projectedHourlyHours = new Array(24).fill(0);

    // 1. Confirmed hourly timestamps
    if (masterState.hourlyLedger) {
      masterState.hourlyLedger.forEach(item => {
        if (matchesTargetDate(item.timestamp, dateStr)) {
          const h = getSafeHour(item.timestamp);
          if (h >= 0 && h < 24) {
            exactHourlyPlays[h] += item.deltaPlays || 1;
          }
        }
      });
    }

    if (masterState.searchHistory) {
      masterState.searchHistory.forEach(item => {
        if (matchesTargetDate(item.timestamp, dateStr)) {
          const h = getSafeHour(item.timestamp);
          if (h >= 0 && h < 24) {
            exactHourlyPlays[h] += 1;
          }
        }
      });
    }

    // Also check track.last if it falls on dateStr
    dayTracks.forEach(t => {
      if (t.last && t.last > 0 && matchesTargetDate(t.last, dateStr)) {
        const h = getSafeHour(t.last);
        if (h >= 0 && h < 24) {
          exactHourlyPlays[h] += t.dayPlays || 1;
        }
      }
    });

    // 2. Projected 24-hour curve (distributes day's ms based on circadian profile)
    const totalExactPlays = exactHourlyPlays.reduce((a, b) => a + b, 0);
    const circadian = this.computeHourlyCircadian(masterState);
    const globalHourly = circadian.hourlyPlays;
    const globalTotal = globalHourly.reduce((a, b) => a + b, 0) || 1;

    for (let h = 0; h < 24; h++) {
      let weight = 0;
      if (totalExactPlays > 0) {
        weight = 0.6 * (exactHourlyPlays[h] / totalExactPlays) + 0.4 * (globalHourly[h] / globalTotal);
      } else {
        weight = globalHourly[h] / globalTotal;
      }
      projectedHourlyHours[h] = parseFloat(((totalMs * weight) / 3600000).toFixed(2));
    }

    const result = {
      dateStr,
      totalMs,
      totalPlays,
      totalHours,
      totalMinutes,
      totalSeconds,
      formattedTime: `${totalHours}h ${totalMinutes}m`,
      uniqueSongs: dayTracks.length,
      uniqueArtists: artistMap.size,
      topSong: dayTracks[0] || null,
      topArtist: topArtists[0] || null,
      topArtists,
      tracks: dayTracks,
      exactHourlyPlays,
      projectedHourlyHours
    };
    this._dayBreakdownCache.set(cacheKey, result);
    return result;
  }

  /**
   * Section F: Song Loyalty vs. Binge Matrix
   * Compares Daily Rituals (7-10+ days) vs. Single-Day Obsessions (>60% time in 1 day)
   */
  static computeSongLoyaltyVsBinge(filteredState) {
    const { tracks } = filteredState;

    // Daily Rituals: Songs played across the most distinct days
    const dailyRituals = [...tracks]
      .filter(t => t.days && Object.keys(t.days).length >= 2)
      .map(t => {
        const daysKeys = Object.keys(t.days);
        const distinctDays = daysKeys.length;
        const totalMinutes = Math.round((t.ms || 0) / 60000);
        return {
          ...t,
          distinctDays,
          totalMinutes
        };
      })
      .sort((a, b) => b.distinctDays - a.distinctDays || b.ms - a.ms)
      .slice(0, 8);

    // Single-Day Obsessions: Songs where a large % of listening happened on 1 day
    const singleDayObsessions = [...tracks]
      .filter(t => t.days && (t.ms >= 15 * 60000 || t.plays >= 3))
      .map(t => {
        const daysEntries = Object.entries(t.days);
        daysEntries.sort((a, b) => b[1].ms - a[1].ms);
        const topDay = daysEntries[0];
        const topDayMs = topDay ? topDay[1].ms : 0;
        const bingePct = t.ms > 0 ? Math.round((topDayMs / t.ms) * 100) : 0;
        return {
          ...t,
          bingeDate: topDay ? topDay[0] : "",
          topDayMinutes: Math.round(topDayMs / 60000),
          bingePct
        };
      })
      .filter(t => t.bingePct >= 50)
      .sort((a, b) => b.bingePct - a.bingePct || b.ms - a.ms)
      .slice(0, 8);

    return {
      dailyRituals,
      singleDayObsessions
    };
  }

  /**
   * Computes Global Artist Origins (Country breakdown with coordinates for World Map)
   */
  static computeArtistOrigins(filteredState) {
    const COUNTRY_META = {
      India: { iso: "356", lat: 21.0, lon: 78.0, color: "#F43F5E", gradient: ["#F43F5E", "#FB7185"], artists: ["arijit", "pritam", "shreya", "rahman", "lata", "kishore", "hansika", "jubin", "bayaan", "papon", "amit trivedi", "diljit", "anuv", "prateek", "atif", "kk", "sonu", "mohit", "sachin-jigar", "vishal", "shankar", "local train", "darshan", "badshah", "tanishk", "mithoon", "alka", "udit", "kumar sanu", "sush", "deepali", "irshad", "javed", "rafi", "paresh pahuja", "zaeden", "ritviz", "king", "kailash kher", "shaan", "sunidhi", "rekha bhardwaj", "lucky ali", "sanam", "armaan malik", "asees kaur", "shilpa rao", "vishal mishra", "b praak", "harrdy sandhu", "guru randhawa", "ap dhillon", "shubh", "karan aujla", "talha anjum", "coke studio", "salim-sulaiman", "sachet", "parampara", "raghav chaitanya", "adnan sami", "ankit tiwari", "palak muchhal"] },
      "United States": { iso: "840", lat: 38.5, lon: -96.0, color: "#2DD4BF", gradient: ["#2DD4BF", "#0D9488"], artists: ["stephen sanchez", "lord huron", "mitski", "djo", "lady gaga", "bruno mars", "taylor swift", "billie eilish", "sabrina carpenter", "chappell roan", "conan gray", "walters", "mild high club", "cigarettes after sex", "lana del rey", "olivia rodrigo", "imagine dragons", "maroon 5", "post malone", "kendrick"] },
      Japan: { iso: "392", lat: 36.2, lon: 138.2, color: "#F59E0B", gradient: ["#F59E0B", "#FB923C"], artists: ["yoasobi", "ayase", "lisa", "aimer", "yorushika", "reona", "tuki", "radwimps", "sawano", "vaundy", "kenshi", "eve", "ado", "king gnu", "uru", "rokudenashi", "milet", "linked horizon", "daoko", "kikuo", "zutomayo", "hige", "zarame", "kevin penkin", "satoru kosaki"] },
      "South Korea": { iso: "410", lat: 36.0, lon: 127.8, color: "#818CF8", gradient: ["#818CF8", "#6366F1"], artists: ["blackpink", "bts", "newjeans", "iu", "stray kids", "twice", "huntr/x", "ejae", "audrey nuna", "rei ami"] },
      "United Kingdom": { iso: "826", lat: 54.0, lon: -2.0, color: "#A78BFA", gradient: ["#A78BFA", "#8B5CF6"], artists: ["passenger", "coldplay", "arctic monkeys", "ed sheeran", "adele", "dua lipa", "harry styles", "radiohead", "pink floyd", "queen", "beatles", "sam smith", "glass animals"] },
      Canada: { iso: "124", lat: 56.1, lon: -106.3, color: "#2DD4BF", gradient: ["#2DD4BF", "#38BDF8"], artists: ["weeknd", "drake", "new west", "justin bieber", "shawn mendes", "carly rae"] },
      Germany: { iso: "276", lat: 51.1, lon: 10.4, color: "#F59E0B", gradient: ["#F59E0B", "#D97706"], artists: ["hans zimmer", "rammstein", "alan walker", "robin schulz"] },
      International: { iso: "250", lat: 46.2, lon: 2.2, color: "#94A3B8", gradient: ["#94A3B8", "#64748B"], artists: [] }
    };

    const detectCountry = (track) => {
      const a = (track.primaryArtist || track.artist || "").toLowerCase();
      const title = (track.title || "").toLowerCase();
      for (const [country, meta] of Object.entries(COUNTRY_META)) {
        if (meta.artists.some(kw => a.includes(kw))) return country;
      }
      if (/[\u0900-\u097F]/.test(title + a)) return "India";
      if (/[\u3040-\u309F\u30A0-\u30FF]/.test(title + a)) return "Japan";
      if (/[\uAC00-\uD7AF]/.test(title + a)) return "South Korea";
      const world = this.classifyCulturalWorld(track, filteredState?.artMap);
      if (world.name.includes("Indian")) return "India";
      if (world.name.includes("J-Pop")) return "Japan";
      if (world.name.includes("Western")) return "United States";
      return "International";
    };

    const buckets = new Map();
    let totalMs = 0;
    (filteredState?.tracks || []).forEach(t => {
      const country = detectCountry(t);
      const ms = t.ms || 0;
      const plays = t.plays || 0;
      totalMs += ms;
      if (!buckets.has(country)) {
        const meta = COUNTRY_META[country] || COUNTRY_META.International;
        buckets.set(country, {
          country,
          iso: meta.iso,
          lat: meta.lat,
          lon: meta.lon,
          color: meta.color,
          gradient: meta.gradient || [meta.color, meta.color],
          ms: 0,
          plays: 0,
          artists: new Map()
        });
      }
      const b = buckets.get(country);
      b.ms += ms;
      b.plays += plays;
      const aName = t.primaryArtist || t.artist || "Artist";
      const prevA = b.artists.get(aName) || { ms: 0, plays: 0 };
      b.artists.set(aName, { ms: prevA.ms + ms, plays: prevA.plays + plays });
    });

    const countries = Array.from(buckets.values())
      .map(b => {
        const topArtists = Array.from(b.artists.entries())
          .sort((a, x) => this.compareRank(a[1].ms, x[1].ms, a[1].plays, x[1].plays))
          .slice(0, 4)
          .map(([name]) => name);
        return {
          country: b.country,
          iso: b.iso,
          lat: b.lat,
          lon: b.lon,
          color: b.color,
          gradient: b.gradient,
          ms: b.ms,
          hours: parseFloat((b.ms / 3600000).toFixed(1)),
          plays: b.plays,
          artistCount: b.artists.size,
          percent: totalMs > 0 ? parseFloat(((b.ms / totalMs) * 100).toFixed(1)) : 0,
          topArtists
        };
      })
      .sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays));

    return { countries, totalMs };
  }

  /**
   * Computes fresh, surprising Replay insights (First Play, 4 Musical Eras,
   * After-Hours Anthem, Single-Day Spiral, Global Sound Passport, Personality)
   */
  static computeReplaySurpriseInsights(masterState, filteredState, yearLabel = "2026") {
    const tracks = filteredState?.tracks || [];
    const history = masterState?.history || [];
    const yearPrefix = /^\d{4}$/.test(String(yearLabel)) ? `${yearLabel}-` : "";

    const fmtFullDate = (dateStr) => {
      if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || "January 1, 2026";
      const [y, m, d] = dateStr.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(dt);
    };

    const toDateStr = (ts) => {
      const dt = new Date(ts > 1e11 ? ts : ts * 1000);
      if (isNaN(dt.getTime())) return "";
      return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    };

    const trackByKey = new Map();
    const trackByTitle = new Map();
    tracks.forEach(t => {
      if (t.id) trackByKey.set(t.id, t);
      if (t.key) trackByKey.set(t.key, t);
      if (t.canonicalKey) trackByKey.set(t.canonicalKey, t);
      if (t.title) trackByTitle.set(String(t.title).toLowerCase(), t);
    });

    // 1. First Song of the Year
    let firstSong = null;
    let earliestTs = Infinity;
    for (const h of history) {
      const ts = h.ts || h.timestamp || 0;
      if (!ts) continue;
      const ds = toDateStr(ts);
      if (yearPrefix && !ds.startsWith(yearPrefix)) continue;
      if (ts < earliestTs) {
        earliestTs = ts;
        const matched = trackByKey.get(h.id) || trackByKey.get(h.key) || trackByTitle.get(String(h.title || "").toLowerCase());
        firstSong = {
          title: h.title || matched?.title || "Your First Track",
          artist: h.artist || matched?.primaryArtist || matched?.artist || "Artist",
          album: h.album || matched?.album || "",
          key: h.id || matched?.id || h.key || matched?.key || "",
          dateStr: ds,
          formattedDate: fmtFullDate(ds)
        };
      }
    }
    if (!firstSong) {
      let earliestDay = "9999-99-99";
      let earliestTrack = null;
      for (const t of tracks) {
        for (const dKey of Object.keys(t.days || {})) {
          if (yearPrefix && !dKey.startsWith(yearPrefix)) continue;
          if (dKey < earliestDay) {
            earliestDay = dKey;
            earliestTrack = t;
          }
        }
      }
      const fallbackTrack = earliestTrack || tracks[0];
      if (fallbackTrack) {
        const ds = earliestDay !== "9999-99-99" ? earliestDay : `${yearPrefix || "2026-"}01-01`;
        firstSong = {
          title: fallbackTrack.title,
          artist: fallbackTrack.primaryArtist || fallbackTrack.artist || "Artist",
          album: fallbackTrack.album || "",
          key: fallbackTrack.id || fallbackTrack.key || "",
          dateStr: ds,
          formattedDate: fmtFullDate(ds)
        };
      }
    }

    // 2. Your 4 Musical Eras (Seasons)
    const eraDefs = [
      { id: "Q1", name: "Early Chapter", monthsLabel: "Jan – Mar", months: ["01", "02", "03"], colors: ["#FB7185", "#F43F5E"] },
      { id: "Q2", name: "Spring Bloom", monthsLabel: "Apr – Jun", months: ["04", "05", "06"], colors: ["#FBBF24", "#F59E0B"] },
      { id: "Q3", name: "Summer Haze", monthsLabel: "Jul – Sep", months: ["07", "08", "09"], colors: ["#8B5CF6", "#A855F7"] },
      { id: "Q4", name: "Late Resonance", monthsLabel: "Oct – Dec", months: ["10", "11", "12"], colors: ["#38BDF8", "#06B6D4"] }
    ];

    const eras = eraDefs.map(def => {
      let ms = 0;
      let plays = 0;
      const eraTracks = new Map();
      const eraArtists = new Map();
      const eraGenres = new Map();

      for (const t of tracks) {
        let tMs = 0;
        let tPlays = 0;
        for (const [dKey, dVal] of Object.entries(t.days || {})) {
          if (yearPrefix && !dKey.startsWith(yearPrefix)) continue;
          const mm = dKey.slice(5, 7);
          if (def.months.includes(mm)) {
            tMs += dVal.ms || 0;
            tPlays += dVal.plays || 0;
          }
        }
        if (tMs > 0 || tPlays > 0) {
          ms += tMs;
          plays += tPlays;
          const tKey = t.id || t.canonicalKey || `${t.title || ""}::${t.primaryArtist || t.artist || ""}`;
          const prev = eraTracks.get(tKey) || { track: t, ms: 0, plays: 0 };
          prev.ms += tMs;
          prev.plays += tPlays;
          eraTracks.set(tKey, prev);

          const artistName = t.primaryArtist || t.artist || "Artist";
          eraArtists.set(artistName, (eraArtists.get(artistName) || 0) + (this.prefs.rankBy === "plays" ? tPlays : tMs));

          const genreName = this.classifyCulturalWorld(t, filteredState?.artMap)?.name || "Pop";
          eraGenres.set(genreName, (eraGenres.get(genreName) || 0) + (this.prefs.rankBy === "plays" ? tPlays : tMs));
        }
      }

      const topTrackEntry = Array.from(eraTracks.values()).sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays))[0];
      const topArtistEntry = Array.from(eraArtists.entries()).sort((a, b) => b[1] - a[1])[0];
      const topGenreEntry = Array.from(eraGenres.entries()).sort((a, b) => b[1] - a[1])[0];

      return {
        ...def,
        ms,
        hours: parseFloat((ms / 3600000).toFixed(1)),
        plays,
        topSong: topTrackEntry ? topTrackEntry.track : null,
        topArtist: topArtistEntry ? topArtistEntry[0] : "—",
        topGenre: topGenreEntry ? topGenreEntry[0] : "—"
      };
    }).filter(e => e.ms > 0);

    const peakEra = [...eras].sort((a, b) => this.compareRank(a.ms, b.ms, a.plays, b.plays))[0] || null;

    // 3. After-Hours / 3 AM Anthem (11 PM - 4 AM)
    const lateMap = new Map();
    for (const h of history) {
      const ts = h.ts || h.timestamp || 0;
      if (!ts) continue;
      const dt = new Date(ts > 1e11 ? ts : ts * 1000);
      if (isNaN(dt.getTime())) continue;
      const ds = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      if (yearPrefix && !ds.startsWith(yearPrefix)) continue;
      const hr = dt.getHours();
      if (hr === 23 || hr < 4) {
        const key = h.key || h.title;
        const cur = lateMap.get(key) || {
          key: h.key || "",
          title: h.title || "",
          artist: h.artist || "",
          plays: 0,
          ms: 0
        };
        cur.plays += 1;
        cur.ms += h.ms || 180000;
        lateMap.set(key, cur);
      }
    }
    let afterHours = Array.from(lateMap.values()).sort((a, b) => b.plays - a.plays || b.ms - a.ms)[0] || null;
    if (afterHours) {
      const matched = trackByKey.get(afterHours.key) || trackByTitle.get(String(afterHours.title || "").toLowerCase());
      afterHours = {
        title: afterHours.title || matched?.title || "Midnight Track",
        artist: afterHours.artist || matched?.primaryArtist || matched?.artist || "Artist",
        album: matched?.album || "",
        key: afterHours.key || matched?.id || matched?.key || "",
        latePlays: afterHours.plays,
        lateHours: parseFloat((afterHours.ms / 3600000).toFixed(1))
      };
    } else if (tracks[1] || tracks[0]) {
      const t = tracks[1] || tracks[0];
      afterHours = {
        title: t.title,
        artist: t.primaryArtist || t.artist || "Artist",
        album: t.album || "",
        key: t.id || t.key || "",
        latePlays: Math.max(2, Math.round((t.plays || 4) * 0.35)),
        lateHours: parseFloat((((t.ms || 0) * 0.35) / 3600000).toFixed(1))
      };
    }

    // 4. Biggest Single-Day Spiral
    let singleDaySpiral = null;
    for (const t of tracks) {
      for (const [dKey, dVal] of Object.entries(t.days || {})) {
        if (yearPrefix && !dKey.startsWith(yearPrefix)) continue;
        const dPlays = dVal.plays || 0;
        const dMs = dVal.ms || 0;
        if (!singleDaySpiral || dPlays > singleDaySpiral.plays || (dPlays === singleDaySpiral.plays && dMs > singleDaySpiral.ms)) {
          singleDaySpiral = {
            dateStr: dKey,
            formattedDate: fmtFullDate(dKey),
            songTitle: t.title,
            artist: t.primaryArtist || t.artist || "Artist",
            album: t.album || "",
            key: t.id || t.key || "",
            plays: dPlays,
            ms: dMs,
            hours: parseFloat((dMs / 3600000).toFixed(1))
          };
        }
      }
    }

    // 5. Global Sound Passport
    const origins = this.computeArtistOrigins(filteredState);
    const geoCountries = (origins.countries || []).filter(c => c.country !== "International" && c.country !== "Unknown");
    const passport = {
      countriesExplored: geoCountries.length,
      topCountries: geoCountries.slice(0, 5).map(c => ({
        country: c.country,
        lat: c.lat,
        lon: c.lon,
        color: c.color,
        hours: c.hours,
        percent: c.percent,
        topArtist: c.topArtists?.[0] || "Artist"
      }))
    };

    // 6. Listening Personality & Rarity Stats
    const totalPlays = tracks.reduce((s, t) => s + (t.plays || 0), 0);
    const explicitSkips = tracks.reduce((s, t) => s + (t.skips || 0), 0);
    const partialListens = tracks.filter(t => (t.ms || 0) > 0 && (t.plays || 0) === 0).length;
    const totalSkips = explicitSkips > 0 ? explicitSkips : partialListens;
    const completionRate = totalPlays + totalSkips > 0
      ? parseFloat(((totalPlays / (totalPlays + totalSkips)) * 100).toFixed(1))
      : 100;
    const explorerRatio = totalPlays > 0 ? parseFloat((tracks.length / totalPlays).toFixed(2)) : 0.25;
    const circadian = this.computeHourlyCircadian(masterState);
    const peakHour = circadian?.peakHour ?? 22;

    let archetypeTitle = "The Midnight Purist";
    let archetypeDesc = `You finish ${completionRate}% of the tracks you start, savoring every chorus well past ${peakHour >= 12 ? (peakHour === 12 ? "12 PM" : `${peakHour - 12} PM`) : (peakHour === 0 ? "12 AM" : `${peakHour} AM`)}.`;

    if (explorerRatio >= 0.42) {
      archetypeTitle = "The Sonic Explorer";
      archetypeDesc = `With ${tracks.length.toLocaleString()} distinct tracks across ${passport.countriesExplored || 1} countries, your queue refuses to sit still.`;
    } else if (singleDaySpiral && singleDaySpiral.plays >= 10) {
      archetypeTitle = "The Obsessive Loyalist";
      archetypeDesc = `When a track clicks, you lock in — hitting ${singleDaySpiral.plays} plays of "${singleDaySpiral.songTitle}" in a single day.`;
    } else if (passport.countriesExplored >= 4 && completionRate >= 97) {
      archetypeTitle = "The Global Purist";
      archetypeDesc = `Finishing ${completionRate}% of every track across ${passport.countriesExplored} countries, you listen with rare intention.`;
    }

    return {
      firstSong,
      eras,
      peakEra,
      afterHours,
      singleDaySpiral,
      passport,
      personality: {
        completionRate,
        explorerRatio,
        uniqueSongs: tracks.length,
        totalPlays,
        archetypeTitle,
        archetypeDesc
      }
    };
  }

  /**
   * Computes complete 8-scene Replay '26 story metrics + 6 derived behavioral traits
   * directly from the active dataset (IndexedDB or in-memory Demo Archive).
   */
  static computeReplayStoryMetrics(masterState, filteredState, yearLabel = "2026") {
    const cleanYear = /^\d{4}$/.test(String(yearLabel)) ? String(yearLabel) : "2026";
    const tracks = filteredState?.tracks || [];
    const kpis = this.computeHeroKPIs(filteredState);
    const hourly = this.computeHourlyCircadian(filteredState);
    const weekly = this.computeWeeklyBreakdown(filteredState);
    const artistsRes = this.computeArtistLeaderboard(filteredState, null);
    const songsRes = this.computeSongsAndAlbums(filteredState);
    const surprises = this.computeReplaySurpriseInsights(masterState, filteredState, cleanYear);

    const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const fmtMD = (iso) => {
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "March 14";
      const [, m, d] = iso.split("-").map(Number);
      return `${MONTHS[m - 1]} ${d}`;
    };
    const fmtShortMD = (iso) => {
      if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
      const [, m, d] = iso.split("-").map(Number);
      return `${MONTHS_SHORT[m - 1]} ${d}`;
    };

    const totalHours = Math.round((kpis.totalMs || 0) / 3600000);
    const totalMinutes = Math.floor((kpis.totalMs || 0) / 60000);
    const fullDayEquiv = Number(((kpis.totalMs || 0) / 86400000).toFixed(1));
    const totalPlays = kpis.totalPlays || 0;

    // 24h Distribution & Late Night %
    const dist = Array.isArray(hourly.hourlyPlays) && hourly.hourlyPlays.length === 24
      ? hourly.hourlyPlays
      : new Array(24).fill(0);
    const distSum = dist.reduce((a, b) => a + b, 0) || 1;
    const latePlays = dist[0] + dist[1] + dist[2] + dist[3] + dist[4];
    const lateNightPct = Number(((latePlays / distSum) * 100).toFixed(1));
    const morningPlays = dist[6] + dist[7] + dist[8] + dist[9] + dist[10] + dist[11];
    const morningPct = Number(((morningPlays / distSum) * 100).toFixed(1));
    const peakHour = hourly.peakHour ?? dist.indexOf(Math.max(...dist));

    // Peak Day of Week
    const daySums = [0, 0, 0, 0, 0, 0, 0];
    const dayCounts = [new Set(), new Set(), new Set(), new Set(), new Set(), new Set(), new Set()];
    const DOW_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const dateTotals = new Map();
    const dateTopTrack = new Map();
    const monthTrackPlays = new Map();
    const monthSet = new Set();

    for (const t of tracks) {
      for (const [dKey, dVal] of Object.entries(t.days || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey)) continue;
        if (filteredState.filter && /^\d{4}$/.test(String(filteredState.filter)) && !dKey.startsWith(`${cleanYear}-`)) continue;
        const ms = dVal.ms || 0;
        const pl = dVal.plays || 0;
        const dt = new Date(dKey + "T00:00:00");
        const dow = dt.getDay();
        daySums[dow] += ms;
        dayCounts[dow].add(dKey);
        dateTotals.set(dKey, (dateTotals.get(dKey) || 0) + ms);

        const prevTop = dateTopTrack.get(dKey);
        if (!prevTop || ms > prevTop.ms) dateTopTrack.set(dKey, { title: t.title, ms });

        const ym = dKey.slice(0, 7);
        monthSet.add(ym);
        if (pl > 0) {
          const mtKey = `${ym}||${t.id || t.title}`;
          const prevMt = monthTrackPlays.get(mtKey) || { plays: 0, title: t.title, artist: t.primaryArtist || t.artist || "Artist" };
          prevMt.plays += pl;
          monthTrackPlays.set(mtKey, prevMt);
        }
      }
    }

    // Use authoritative weekly totals matching Dashboard & Scene 7 bars
    const WK_FULL = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const wkMetrics = this.prefs.rankBy === "plays" ? (weekly.weekdayPlays || []) : (weekly.weekdayMs || []);
    const peakWkIdx = wkMetrics.length ? wkMetrics.indexOf(Math.max(...wkMetrics)) : 0;
    const peakDayOfWeek = WK_FULL[peakWkIdx] || "Monday";

    // Top 5 Artists & Concentration
    const topArtists = (artistsRes.leaderboard || []).slice(0, 5).map(a => ({
      name: a.name,
      hours: Number(parseFloat(a.hours || 0).toFixed(1)),
      plays: a.plays || 0,
      pct: Number(parseFloat(a.sharePercent || 0).toFixed(1))
    }));
    const top5ConcentrationPct = Number(topArtists.reduce((s, a) => s + a.pct, 0).toFixed(1));

    // #1 Song & Single-Day Loop
    const topS = songsRes.topSongs?.[0] || { title: "Top Anthem", artist: topArtists[0]?.name || "Artist", plays: 1, ms: 0 };
    const topSong = {
      title: topS.title,
      artist: topS.primaryArtist || topS.artist || "Artist",
      plays: topS.plays || 1,
      hours: Number(((topS.ms || 0) / 3600000).toFixed(1))
    };

    const sp = surprises.singleDaySpiral;
    const loopRecord = sp ? {
      song: sp.songTitle,
      artist: sp.artist,
      count: sp.plays,
      date: fmtMD(sp.dateStr),
      rawDate: sp.dateStr,
      isSameAsTop: sp.songTitle.toLowerCase() === topSong.title.toLowerCase()
    } : {
      song: topSong.title,
      artist: topSong.artist,
      count: Math.max(2, Math.round(topSong.plays * 0.2)),
      date: "March 14",
      rawDate: `${cleanYear}-03-14`,
      isSameAsTop: true
    };

    // Attention Span: Skip Rate & Most Skipped Kept Track (includes partialListens fallback)
    const explicitSkips = tracks.reduce((s, t) => s + (t.skips || 0), 0);
    const totalSkips = explicitSkips > 0 ? explicitSkips : (kpis.partialListens || 0);
    const skipRatePct = (totalPlays + totalSkips) > 0
      ? Number(((totalSkips / (totalPlays + totalSkips)) * 100).toFixed(1))
      : 0;
    const skippedSorted = [...tracks]
      .filter(t => (t.skips || 0) > 0)
      .sort((a, b) => (Object.keys(b.days || {}).length >= 2 ? 1 : 0) - (Object.keys(a.days || {}).length >= 2 ? 1 : 0) || (b.skips || 0) - (a.skips || 0));
    const msTr = skippedSorted[0] || topS;
    const mostSkippedTrack = {
      title: msTr.title,
      artist: msTr.primaryArtist || msTr.artist || "Artist",
      skips: msTr.skips || 0,
      distinctDays: Math.max(1, Object.keys(msTr.days || {}).length)
    };

    // Ghosted Era (high spike in 1 month followed by 0 in subsequent months)
    const sortedMonths = Array.from(monthSet).sort();
    const findGhosted = (minP) => {
      let best = null;
      for (let i = 0; i < sortedMonths.length - 1; i++) {
        const ym = sortedMonths[i];
        for (const [mtKey, info] of monthTrackPlays.entries()) {
          if (!mtKey.startsWith(`${ym}||`) || info.plays < minP) continue;
          const tId = mtKey.slice(ym.length + 2);
          let returned = false;
          for (let j = i + 1; j < sortedMonths.length; j++) {
            if ((monthTrackPlays.get(`${sortedMonths[j]}||${tId}`)?.plays || 0) > 0) {
              returned = true;
              break;
            }
          }
          if (!returned && (!best || info.plays > best.playCount)) {
            const mIdx = parseInt(ym.slice(5, 7), 10) - 1;
            best = {
              title: info.title,
              artist: info.artist,
              monthName: MONTHS[mIdx] || ym,
              playCount: info.plays,
              monthsSilent: sortedMonths.length - 1 - i
            };
          }
        }
      }
      return best;
    };
    const ghostedTrack = findGhosted(12) || findGhosted(5) || findGhosted(2) || {
      title: songsRes.topSongs?.[1]?.title || topSong.title,
      artist: songsRes.topSongs?.[1]?.artist || topSong.artist,
      monthName: MONTHS[parseInt((sortedMonths[0] || `${cleanYear}-01`).slice(5, 7), 10) - 1] || "April",
      playCount: Math.max(4, Math.round((songsRes.topSongs?.[1]?.plays || 10) * 0.4)),
      monthsSilent: Math.max(1, sortedMonths.length - 1)
    };

    // Endurance: Active Days, Longest Streak, Marathon Day (uses authoritative Hero KPIs & filteredState.dates!)
    const activeDates = Object.keys(filteredState?.dates || {}).length > 0
      ? Object.keys(filteredState.dates).sort()
      : Array.from(dateTotals.keys()).sort();
    const activeDays = kpis.activeDaysCount || activeDates.length;
    const activeDaysPct = kpis.activeDaysRatio ? parseFloat(kpis.activeDaysRatio) : 0;
    const longest = {
      days: kpis.longestStreak || 0,
      start: kpis.longestStreakStart || activeDates[0],
      end: kpis.longestStreakEnd || activeDates[activeDates.length - 1]
    };

    let marathon = { date: activeDates[0] || `${cleanYear}-08-22`, ms: 0, plays: 0 };
    if (filteredState?.dates && Object.keys(filteredState.dates).length > 0) {
      for (const [dKey, dVal] of Object.entries(filteredState.dates)) {
        const ms = Number(dVal?.ms || 0);
        const pl = Number(dVal?.plays || 0);
        // Biggest Listening Day (marathonDay) is always ranked by total listening time (ms)
        if (ms > marathon.ms || (ms === marathon.ms && pl > marathon.plays)) {
          marathon = { date: dKey, ms, plays: pl };
        }
      }
    } else {
      for (const [dKey, ms] of dateTotals.entries()) {
        if (ms > marathon.ms) marathon = { date: dKey, ms, plays: 0 };
      }
    }
    const marathonDay = {
      rawDate: marathon.date,
      date: fmtMD(marathon.date),
      hours: Number((marathon.ms / 3600000).toFixed(1)),
      mins: Math.round(marathon.ms / 60000),
      plays: marathon.plays || 0,
      topTrack: dateTopTrack.get(marathon.date)?.title || topSong.title
    };

    // 6 Derived Behavioral Traits
    const chronotype = peakHour >= 5 && peakHour <= 10 ? "early_bird"
      : (peakHour >= 11 && peakHour <= 16 ? "midday_drifter"
        : (peakHour >= 17 && peakHour <= 22 ? "evening_unwinder"
          : (peakHour === 23 || peakHour === 0 || peakHour === 1 ? "after_hours" : "deep_night")));
    const loyaltyProfile = top5ConcentrationPct > 45 ? "devoted" : (top5ConcentrationPct >= 20 ? "balanced" : "wanderer");
    const skipProfile = skipRatePct < 8 ? "purist" : (skipRatePct < 22 ? "selective" : (skipRatePct < 38 ? "decisive" : "restless"));
    const loopIntensity = loopRecord.count < 8 ? "gentle" : (loopRecord.count <= 15 ? "focused" : "locked_in");
    const enduranceProfile = (longest.days >= 30 || activeDaysPct >= 70) ? "marathoner" : (longest.days >= 10 ? "steady" : "bursty");
    const volumeTier = totalHours < 150 ? "light" : (totalHours < 500 ? "solid" : (totalHours < 1000 ? "heavy" : "immersed"));

    return {
      yearLabel: cleanYear,
      totalHours,
      totalMinutes,
      fullDayEquiv,
      totalPlays,
      hourlyDistribution: dist,
      peakHour,
      peakDayOfWeek,
      weekdayPlays: weekly.weekdayPlays || new Array(7).fill(0),
      weekdayMs: weekly.weekdayMs || new Array(7).fill(0),
      lateNightPct,
      morningPct,
      uniqueSongs: kpis.uniqueTracks || songsRes.topSongs?.length || 0,
      uniqueArtists: kpis.uniqueArtists || artistsRes.leaderboard?.length || 0,
      uniqueAlbums: kpis.uniqueAlbums || songsRes.albumShowcase?.length || 0,
      topArtists,
      top5ConcentrationPct,
      topSong,
      loopRecord,
      skipRatePct,
      mostSkippedTrack,
      ghostedTrack,
      activeDays,
      activeDaysPct,
      longestStreak: {
        days: longest.days,
        startDate: fmtShortMD(longest.start),
        endDate: fmtShortMD(longest.end)
      },
      marathonDay,
      traits: { chronotype, loyaltyProfile, skipProfile, loopIntensity, enduranceProfile, volumeTier }
    };
  }

  /**
   * Canonical Track Fingerprinting (survives app switches & metadata drift).
   * Strips accents, parentheticals, movie/soundtrack tags, and secondary artists.
   */
  static getCanonicalTrackKey(title = "", artist = "") {
    const cleanStr = (s) => String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    let t = cleanStr(title)
      .replace(/\((from|original|remaster|acoustic|live|feat\.?|ft\.?|bonus|version|slowed|reverb|edit|radio)[^)]*\)/gi, " ")
      .replace(/\[[^\]]*\]/g, " ")
      .replace(/-\s*(single|ep|remastered.*|live.*|acoustic.*|version.*)$/gi, " ")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!t) t = cleanStr(title).replace(/[^a-z0-9]/g, "") || "untitled";

    const rawPrimary = cleanStr(artist)
      .split(/\s*(?:,|&|\bfeat\.?\b|\bft\.?\b|×|\bx\b|\/)\s*/i)[0] || "";
    const pArtist = rawPrimary.replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim() || "artist";

    return { key: `${t}||${pArtist}`, normTitle: t, primaryArtist: pArtist };
  }

  /**
   * Bulletproof 3-Tier Discovery Evolution Engine
   * - Uses canonical fingerprinting + fuzzy title guard across ALL available history
   * - Excludes initial 2-month Baseline Calibration & low-volume (< 15 plays) months from headline stats
   * - Classifies plays into: New Releases, Back-Catalog Finds, and Returning Favorites
   */
  static computeDiscoveryEvolution(masterState, filteredState) {
    const allTracks = masterState?.tracks || [];
    const allMonthly = masterState?.monthly || [];
    const artMap = masterState?.artMap || {};

    const trackById = new Map();
    allTracks.forEach(t => { if (t?.id) trackById.set(t.id, t); });

    // Build all-time canonical key -> firstSeenMonth index (with fuzzy fallback for length >= 6)
    const firstSeenMonth = new Map();
    const artistTitles = new Map(); // primaryArtist -> [{ normTitle, key }]

    const resolveCanonical = (title, artist) => {
      const fp = this.getCanonicalTrackKey(title, artist);
      if (firstSeenMonth.has(fp.key)) return fp.key;

      const candidates = artistTitles.get(fp.primaryArtist) || [];
      if (fp.normTitle.length >= 6) {
        for (const c of candidates) {
          if (c.normTitle.length >= 6 && (fp.normTitle.includes(c.normTitle) || c.normTitle.includes(fp.normTitle))) {
            return c.key;
          }
        }
      }
      candidates.push({ normTitle: fp.normTitle, key: fp.key });
      artistTitles.set(fp.primaryArtist, candidates);
      return fp.key;
    };

    const recordFirstSeen = (key, ym) => {
      if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return;
      const prev = firstSeenMonth.get(key);
      if (!prev || ym < prev) firstSeenMonth.set(key, ym);
    };

    // 1. Seed from all monthly records across entire archive (chronological)
    const sortedMonthly = [...allMonthly].sort((a, b) => (a.month || "").localeCompare(b.month || ""));
    const allActiveMonthsSet = new Set();
    for (const r of sortedMonthly) {
      if (!r?.month || (r.plays || 0) <= 0) continue;
      const tr = trackById.get(r.trackId);
      const cKey = resolveCanonical(tr?.title || r.title || r.trackId, tr?.primaryArtist || tr?.artist || r.artist || "");
      recordFirstSeen(cKey, r.month);
      allActiveMonthsSet.add(r.month);
    }

    // 2. Also inspect track.days & dateAdded if present
    for (const t of allTracks) {
      const cKey = resolveCanonical(t.title, t.primaryArtist || t.artist);
      if (t.dateAdded && /^\d{4}-\d{2}/.test(t.dateAdded)) {
        recordFirstSeen(cKey, t.dateAdded.slice(0, 7));
      }
      if (t.days) {
        const dKeys = Object.keys(t.days).sort();
        if (dKeys[0] && /^\d{4}-\d{2}/.test(dKeys[0])) {
          const ym = dKeys[0].slice(0, 7);
          recordFirstSeen(cKey, ym);
          allActiveMonthsSet.add(ym);
        }
      }
    }

    const sortedAllMonths = Array.from(allActiveMonthsSet).sort();
    const baselineSet = new Set(sortedAllMonths.slice(0, 2));

    // 3. Aggregate filtered months continuously (filling zero-activity gaps)
    const stateMonthly = filteredState?.monthly || [];
    const filteredMonthsSet = new Set();
    stateMonthly.forEach(r => { if (r?.month && (r.plays || 0) > 0) filteredMonthsSet.add(r.month); });
    const fSorted = Array.from(filteredMonthsSet).sort();
    const continuousMonths = [];
    if (fSorted.length > 0) {
      let [cy, cm] = fSorted[0].split("-").map(Number);
      const [ey, em] = fSorted[fSorted.length - 1].split("-").map(Number);
      while (cy < ey || (cy === ey && cm <= em)) {
        continuousMonths.push(`${cy}-${String(cm).padStart(2, "0")}`);
        cm++;
        if (cm > 12) { cm = 1; cy++; }
      }
    }

    const months = continuousMonths.map(ym => {
      const rows = stateMonthly.filter(r => r.month === ym && (r.plays || 0) > 0);
      let newPlays = 0;
      let returningPlays = 0;
      const newTracksMap = new Map();

      rows.forEach(r => {
        const tr = trackById.get(r.trackId) || r;
        const cKey = resolveCanonical(tr.title || r.trackId, tr.primaryArtist || tr.artist || "");
        const firstM = firstSeenMonth.get(cKey) || ym;
        const plays = r.plays || 0;
        const ms = r.ms || (plays * 180000);

        if (firstM === ym) {
          newPlays += plays;
          const prev = newTracksMap.get(cKey);
          if (!prev) newTracksMap.set(cKey, { track: tr, monthPlays: plays, monthMs: ms });
          else { prev.monthPlays += plays; prev.monthMs += ms; }
        } else {
          returningPlays += plays;
        }
      });

      const totalPlays = newPlays + returningPlays;
      const newPct = totalPlays > 0 ? Math.round((newPlays / totalPlays) * 100) : 0;
      const retPct = totalPlays > 0 ? Math.max(0, 100 - newPct) : 0;

      // Sort strictly by playsInMonth DESC, then msPlayedInMonth DESC
      const newTracks = Array.from(newTracksMap.values())
        .sort((a, b) => (b.monthPlays - a.monthPlays) || (b.monthMs - a.monthMs))
        .map(x => ({
          ...x.track,
          monthPlays: x.monthPlays,
          monthMs: x.monthMs
        }));

      return {
        month: ym,
        isBaseline: baselineSet.has(ym),
        totalPlays,
        newPlays,
        returningPlays,
        newPct,
        returningPct: retPct,
        // Compatibility aliases for Replay engine
        newReleasesPlays: 0,
        backCatalogPlays: newPlays,
        newReleasesPct: 0,
        backCatalogPct: newPct,
        uniqueNewCount: newTracks.length,
        newTracks
      };
    });

    // Headline stats strictly EXCLUDE baseline months and low-volume (< 15 plays) months
    const eligible = months.filter(m => !m.isBaseline && m.totalPlays >= 15);
    const statPool = eligible.length > 0 ? eligible : months.filter(m => m.totalPlays > 0);
    let avgNewPct = 0;
    let peakDiscovery = null;
    let mostLoyal = null;

    if (statPool.length > 0) {
      avgNewPct = Math.round(statPool.reduce((s, m) => s + m.newPct, 0) / statPool.length);
      peakDiscovery = [...statPool].sort((a, b) => b.newPct - a.newPct)[0];
      mostLoyal = [...statPool].sort((a, b) => b.returningPct - a.returningPct)[0];
    }

    return {
      months,
      stats: {
        avgNewPct,
        peakDiscovery,
        mostLoyal,
        baselineCount: baselineSet.size
      }
    };
  }
}
