/**
 * BitChord Pulse - Apple Music "Liquid Glass" Master Application Controller
 * Features 3-Mode Master Switcher (All-Time | Monthly | Daily),
 * Vinyl Record Player with Animated Waveform EQ,
 * Dynamic Min-Max Normalized GitHub Contribution Heatmap with Glow Tiers & Legend,
 * Reactive Library Tab with Live Search, Sort, 4 Sub-Tabs & Cultural World Filters,
 * Artist Gravity Constellation Canvas, Song Loyalty vs. Binge Matrix,
 * and Song/Album Deep-Dive Dossier Modals.
 */

import { pulseDB } from "./db.js";
import { PulseAnalytics } from "./analytics.js";
import { artEngine } from "./art-engine.js";
import { pulsePlayer } from "./player.js";
import { replayVideo } from "./replay-video.js?v=20261213w";
import { icon } from "./icons.js";
import { gdriveSync } from "./gdrive-sync.js";
import { generateDemoArchiveState } from "./sample-archive.js";
import { parseAndConvertYouTubeTakeout } from "./ytmusic-importer.js?v=20261213k";
import { parseAndConvertSpotifyExport, parseAndConvertAppleMusicCsv, parseAndConvertAppleMusicFolder } from "./streaming-importers.js?v=20261213w";
import { formatMonthLabel, formatMonthFull, formatMonthCompact, formatDateFull, formatHour12, formatNumber, pluralize, setTimeFormatPreference } from "./formatters.js";
import { settingsManager, ACCENT_PRESETS } from "./settings.js?v=20261213n";

class BitChordPulseApp {
 constructor() {
    this.masterState = null;
    this.currentTab = "listen-now";
    this.masterTimeMode = "all-time"; // 'all-time' | 'yearly' | 'monthly' | 'weekly' | 'daily'
    this.currentListenNowMode = "all-time"; // backward-compatible alias
    this.currentTimeframe = "all";

    this.selectedYear = null;
    this.availableYears = [];
    this.heatmapYear = null;
    
    this.selectedMonth = "all";
    this.availableMonths = [];

    this.selectedWeekKey = null;
    this.availableWeeks = [];
    this.weeklyWindowStart = 0;
    
    this.selectedDayDate = null;
    this.availableDays = [];
    this.dailyWindowStart = 0;
    this.dayHourlyMode = "projected"; // 'projected' | 'exact'

    const s = settingsManager.get();
    this.monthMetric = s.data.rankBy === "plays" ? "plays" : "hours"; // 'hours' or 'plays'
    this.heatmapViewMode = "github"; // 'github' or 'month-cover'

    // Library Tab Reactive State
    this.activeLibraryTab = "all-songs"; // 'all-songs' | 'albums' | 'consistent' | 'skipped'
    this.librarySearchQuery = "";
    this.librarySortBy = s.data.rankBy === "plays" ? "plays-desc" : "hours-desc";
    this.libraryGenreFilter = "all";

    this.charts = {};
    this.constellationAnimId = null;
 }

 getThemePalette() {
    return settingsManager.getThemePalette();
 }

 isPlaysRanked() {
    return settingsManager.get().data.rankBy === "plays";
 }

 syncAnalyticsPreferences() {
    const s = settingsManager.get();
    settingsManager.applyToDOM();
    setTimeFormatPreference(s.data.timeFormat);
    PulseAnalytics.setPreferences({
      rankBy: s.data.rankBy,
      creditMode: s.data.creditMode,
      mergeDuplicates: Boolean(s.data.mergeDuplicates),
      excludePartials: Boolean(s.data.excludePartials)
    });
 }

 syncProfileUI() {
    const p = settingsManager.get().profile || {};
    const cleanName = (p.name || "").trim();
    const initial = cleanName ? cleanName.slice(0, 1).toUpperCase() : "M";
    const avatarEl = document.getElementById("sidebar-profile-avatar");
    const nameEl = document.getElementById("sidebar-profile-name");
    const subEl = document.getElementById("sidebar-profile-sub");
    if (avatarEl) avatarEl.textContent = initial;
    if (nameEl) nameEl.textContent = cleanName || "Settings";
    if (subEl) {
      const parts = [];
      if (p.age) parts.push(`Age ${p.age}`);
      if (p.favoriteGenre) parts.push(p.favoriteGenre);
      subEl.textContent = parts.length > 0 ? parts.join(" · ") : "Profile · Theme · Data";
    }
 }

 artImgAttrs(trackId) {
    const safeId = trackId ? String(trackId).replace(/"/g, "&quot;") : "";
    return `data-track-art="${safeId}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src=window.__mustatsFallbackArt||'';}"`;
 }

 artistImgAttrs(name) {
    const safeName = name ? encodeURIComponent(name) : "";
    return `data-artist-portrait="${safeName}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src=window.__mustatsFallbackArt||'';}"`;
 }

  async init() {
    this.syncAnalyticsPreferences();
    this.syncProfileUI();
    try {
      this.attachEventListeners();
    } catch (err) {
      console.error("attachEventListeners error:", err);
    }

    // User requested full database wipe: show empty state until user updates/uploads backup
    const USER_CLEARED_FLAG = "mustats_user_cleared_empty_v3";
    if (!localStorage.getItem(USER_CLEARED_FLAG)) {
      try {
        await pulseDB.resetDatabase();
        PulseAnalytics.clearFilterCache();
        localStorage.setItem(USER_CLEARED_FLAG, "true");
        localStorage.removeItem("lastActiveTab");
        localStorage.removeItem("mustats_active_time_mode");
        localStorage.removeItem("mustats_active_subtab");
      } catch (err) {
        console.warn("Database reset error:", err);
      }
    }

    await this.loadDatabase();
  }

  /**
    * Load data from IndexedDB
    */
  async loadDatabase() {
    const wmSafety = setTimeout(() => {
      const wmEl = document.getElementById("sidebar-watermark-text");
      if (wmEl && wmEl.textContent.includes("Checking")) wmEl.textContent = "No Backup Yet";
    }, 2500);
    try {
      this.masterState = await pulseDB.getMasterState();
      clearTimeout(wmSafety);

      if (!this.masterState || !this.masterState.tracks || this.masterState.tracks.length === 0) {
        this.renderHeaderAndStatus();
        this.renderEmptyState(true);
      } else {
        this.renderEmptyState(false);
        this.extractDatesAndMonths();
        this.renderApplication();
      }
    } catch (err) {
      clearTimeout(wmSafety);
      console.error("Failed to load IndexedDB state:", err);
      this.renderHeaderAndStatus();
      this.showToast("Database Error", err.message, "error");
    }
  }

 extractDatesAndMonths() {
    const monthSet = new Set();
    const daySet = new Set();

    if (this.masterState.monthly) {
      this.masterState.monthly.forEach(m => {
        if (m.month) monthSet.add(m.month);
        if (m.days) {
          Object.keys(m.days).forEach(d => daySet.add(d));
        }
      });
    }

    if (this.masterState.tracks) {
      this.masterState.tracks.forEach(t => {
        if (t.days) {
          Object.keys(t.days).forEach(d => daySet.add(d));
        }
      });
    }

    if (this.masterState.dayLedger) {
      Object.keys(this.masterState.dayLedger).forEach(d => {
        if (d && d.length === 10) {
          daySet.add(d);
          monthSet.add(d.slice(0, 7));
        }
      });
    }

    this.availableMonths = Array.from(monthSet).sort();
    this.availableDays = Array.from(daySet).sort();

    // Extract unique recorded years
    const yearSet = new Set();
    this.availableDays.forEach(d => {
      if (d && d.length >= 4) yearSet.add(d.slice(0, 4));
    });
    this.availableMonths.forEach(m => {
      if (m && m.length >= 4) yearSet.add(m.slice(0, 4));
    });
    this.availableYears = Array.from(yearSet).sort();
    if (this.availableYears.length === 0) {
      this.availableYears = ["2026"];
    }
    if (!this.selectedYear || !this.availableYears.includes(this.selectedYear)) {
      this.selectedYear = this.availableYears[this.availableYears.length - 1];
    }
    if (!this.heatmapYear || !this.availableYears.includes(this.heatmapYear)) {
      this.heatmapYear = this.selectedYear;
    }

    // Extract unique ISO Monday-to-Sunday week ranges
    const weeksMap = new Map();
    this.availableDays.forEach(dayStr => {
      const w = this.getWeekRange(dayStr);
      if (!weeksMap.has(w.key)) {
        weeksMap.set(w.key, w);
      }
    });

    this.availableWeeks = Array.from(weeksMap.values()).sort((a, b) => a.start.localeCompare(b.start));

    if (this.availableMonths.length > 0 && (!this.selectedMonth || this.selectedMonth === "all")) {
      this.selectedMonth = this.availableMonths[this.availableMonths.length - 1];
    }

    if (this.availableWeeks.length > 0 && (!this.selectedWeekKey || !this.availableWeeks.some(w => w.key === this.selectedWeekKey))) {
      this.selectedWeekKey = this.availableWeeks[this.availableWeeks.length - 1].key;
    }

    if (this.availableWeeks.length > 0) {
      this.weeklyWindowStart = Math.max(0, this.availableWeeks.length - 5);
    }

    if (this.availableDays.length > 0 && (!this.selectedDayDate || !this.availableDays.includes(this.selectedDayDate))) {
      this.selectedDayDate = this.availableDays[this.availableDays.length - 1];
    }

    if (this.availableDays.length > 0) {
      this.dailyWindowStart = Math.max(0, this.availableDays.length - 5);
    }
 }

 getWeekRange(dateStr) {
    const d = new Date(dateStr + "T12:00:00Z");
    const day = d.getUTCDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() + diffToMon);
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    const toStr = dt => dt.toISOString().split("T")[0];
    const start = toStr(monday);
    const end = toStr(sunday);
    const startParts = start.split("-");
    const endParts = end.split("-");
    const sameMonth = startParts[0] === endParts[0] && startParts[1] === endParts[1];
    const startShort = this.formatDateShort(start);
    const endShort = this.formatDateShort(end);
    const label = sameMonth
      ? `${startShort}–${parseInt(endParts[2], 10)}`
      : `${startShort} – ${endShort}`;
    return {
      start,
      end,
      key: `week:${start}:${end}`,
      label
    };
 }

 formatWeekLabel(weekKey) {
    if (!weekKey) return "";
    const cleanKey = weekKey.startsWith("week:") ? weekKey.replace("week:", "") : weekKey;
    const [start, end] = cleanKey.split(":");
    if (!start || !end) return weekKey;
    const startParts = start.split("-");
    const endParts = end.split("-");
    const sameMonth = startParts[0] === endParts[0] && startParts[1] === endParts[1];
    const startShort = this.formatDateShort(start);
    const endShort = this.formatDateShort(end);
    return sameMonth
      ? `${startShort}–${parseInt(endParts[2], 10)}`
      : `${startShort} – ${endShort}`;
 }

 /**
   * Main render orchestrator
   */
 renderApplication() {
    if (!this.masterState || this.masterState.tracks.length === 0) return;

    const filteredGlobal = PulseAnalytics.filterState(
      this.masterState,
      this.currentTimeframe,
      false
    );

    this.renderHeaderAndStatus();
    this.renderTabListenNow(filteredGlobal);
    this.renderTabTimeRhythm();
    this.renderTabArtists(filteredGlobal);
    this.renderTabSongsAlbums(filteredGlobal);
    this.renderTabDnaRig(filteredGlobal);
 }

  applyArtworkAmbientTint(url, heroEl, chipEl = null) {
    if (!url || !heroEl) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        const px = ctx.getImageData(0, 0, 24, 24).data;
        const samples = [];
        for (let i = 0; i < px.length; i += 32) {
          const r = px[i], g = px[i + 1], b = px[i + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum > 32 && lum < 220) samples.push([r, g, b]);
        }
        if (samples.length < 2) return;
        const [r1, g1, b1] = samples[0];
        const [r2, g2, b2] = samples[Math.floor(samples.length / 2)];
        const tailBg = this.getThemePalette().isLight ? "rgba(255,255,255,0.86)" : "rgba(16,16,22,0.74)";
        heroEl.style.background = `linear-gradient(108deg, rgba(${r1},${g1},${b1},0.46) 0%, rgba(${r2},${g2},${b2},0.22) 48%, ${tailBg} 100%)`;
        heroEl.style.borderColor = `rgba(${r1},${g1},${b1},0.34)`;
        heroEl.style.boxShadow = `0 20px 48px rgba(0,0,0,0.42), inset 0 1px 0 rgba(255,255,255,0.12), 0 0 60px rgba(${r1},${g1},${b1},0.16)`;
        if (chipEl) {
          chipEl.style.background = `rgba(${r1},${g1},${b1},0.24)`;
          chipEl.style.borderColor = `rgba(${r1},${g1},${b1},0.48)`;
        }
      } catch (_) {}
    };
    img.src = url;
  }

  renderHeaderAndStatus() {
    const wm = this.masterState?.watermark;
    const watermarkText = wm
      ? new Date(wm).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        })
      : "No Data";

    const sidebarWm = document.getElementById("sidebar-watermark-text");
    const headerSynced = document.getElementById("header-synced-pill");

    if (sidebarWm) sidebarWm.textContent = wm ? `Synced: ${watermarkText}` : "No Backup Yet";
    if (headerSynced) headerSynced.textContent = wm ? `Synced: ${watermarkText}` : "No Backup Yet";
 }

 /**
   * =========================================================================
   * Universal 4-Mode Master Time Switcher (All-Time | Monthly | Weekly | Daily)
   * Common across ALL tabs (Listen Now, Rhythm, Artists, Library, DNA)
   * =========================================================================
   */
 renderTabListenNow(filteredGlobal) {
    this.updateListenNowSubviews(this.masterTimeMode);
 }

 setListenNowMode(mode) {
    // Backward-compatible alias
    this.setMasterTimeMode(mode);
 }

 setMasterTimeMode(mode) {
    this.masterTimeMode = mode;
    this.currentListenNowMode = mode;

    // 1. Update Segmented Pill Active State
    document.querySelectorAll("#global-master-mode-switcher .master-pill-btn, #ln-master-mode-switcher .master-pill-btn").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-mode") === mode);
    });

    // 2. Manage Subnav Visibility & Strips
    const yearlySubnav = document.getElementById("subnav-yearly-bar");
    const monthlySubnav = document.getElementById("subnav-monthly-bar");
    const customSubnav = document.getElementById("subnav-custom-bar");
    const dailySubnav = document.getElementById("subnav-daily-bar");

    yearlySubnav?.classList.toggle("hidden", mode !== "yearly");
    monthlySubnav?.classList.toggle("hidden", mode !== "monthly");
    customSubnav?.classList.toggle("hidden", mode !== "custom");
    dailySubnav?.classList.toggle("hidden", mode !== "daily");

    // Hide master nav completely if currently on Time & Rhythm tab
    const masterNav = document.getElementById("universal-master-time-nav");
    if (masterNav && this.currentTab === "time-rhythm") {
      masterNav.classList.add("hidden");
    }

    // 3. Compute active currentTimeframe and update badge
    const badge = document.getElementById("global-master-mode-meta-badge") || document.getElementById("master-mode-meta-badge");

    if (mode === "all-time") {
      this.currentTimeframe = "all";
      if (badge && this.availableDays.length > 0) {
        const first = this.formatDateShort(this.availableDays[0]);
        const last = this.formatDateShort(this.availableDays[this.availableDays.length - 1]);
        badge.textContent = `All-Time Observatory • ${first} – ${last} (${this.availableDays.length} Active Days)`;
      }
    } else if (mode === "yearly") {
      this.currentTimeframe = this.selectedYear || "all";
      if (badge) {
        badge.textContent = `Yearly Observatory • ${this.selectedYear || "2026"}`;
      }
    } else if (mode === "monthly") {
      this.currentTimeframe = this.selectedMonth || "all";
      if (badge) {
        badge.textContent = `Monthly Focus • ${this.formatMonthName(this.selectedMonth)}`;
      }
    } else if (mode === "custom") {
      if (!this.customRangeStart || !this.customRangeEnd) {
        const latest = this.availableDays[this.availableDays.length - 1] || new Date().toISOString().slice(0, 10);
        const earliest = this.availableDays[0] || latest;
        const dEnd = new Date(latest + "T00:00:00");
        const dStart = new Date(dEnd);
        dStart.setDate(dStart.getDate() - 29);
        const startIso = dStart.toISOString().slice(0, 10);
        this.customRangeStart = startIso < earliest ? earliest : startIso;
        this.customRangeEnd = latest;
      }
      if (this.customRangeStart > this.customRangeEnd) {
        const tmp = this.customRangeStart;
        this.customRangeStart = this.customRangeEnd;
        this.customRangeEnd = tmp;
      }
      this.currentTimeframe = `range:${this.customRangeStart}:${this.customRangeEnd}`;
      const readoutEl = document.getElementById("custom-range-readout");
      const spanDays = Math.max(1, Math.round((new Date(this.customRangeEnd + "T00:00:00") - new Date(this.customRangeStart + "T00:00:00")) / 86400000) + 1);
      const formattedSpan = `${this.formatDateShort(this.customRangeStart)} – ${this.formatDateLong(this.customRangeEnd)} · ${pluralize(spanDays, "day")}`;
      if (readoutEl) readoutEl.textContent = formattedSpan;
      if (badge) badge.textContent = `Custom Range • ${formattedSpan}`;
      if (!this._calViewYear) {
        const dt = new Date(this.customRangeEnd + "T00:00:00");
        this._calViewYear = dt.getFullYear();
        this._calViewMonth = dt.getMonth();
      }
      this.renderCustomRangeCalendar();
    } else if (mode === "weekly") {
      this.currentTimeframe = this.selectedWeekKey || "all";
      if (badge && this.selectedWeekKey) {
        badge.textContent = `Weekly Focus • ${this.formatWeekLabel(this.selectedWeekKey)}`;
      }
    } else if (mode === "daily") {
      this.currentTimeframe = this.selectedDayDate || "all";
      if (badge && this.selectedDayDate) {
        badge.textContent = `Daily Breakdown • ${this.formatDateLong(this.selectedDayDate)}`;
      }
    }

    // 4. Update the active global subnav strip so pills are ALWAYS visually synchronized across all tabs
    this.updateGlobalSubnavStrips();

    // 5. Single-pass refresh of active tab (prevents triple-rendering and lag)
    this.refreshActiveTab();
 }

 updateGlobalSubnavStrips() {
    if (this.masterTimeMode === "yearly") {
      this.renderYearlyStrip();
    } else if (this.masterTimeMode === "monthly") {
      this.renderMonthlyStrip();
    } else if (this.masterTimeMode === "weekly") {
      this.renderWeeklyStrip();
    } else if (this.masterTimeMode === "daily") {
      this.renderDailyStrip();
    }
 }

 updateListenNowSubviews(mode) {
    const allTimePanel = document.getElementById("ln-view-alltime");
    const monthlyPanel = document.getElementById("ln-view-monthly");
    const weeklyPanel = document.getElementById("ln-view-weekly");
    const dailyPanel = document.getElementById("ln-view-daily");

    allTimePanel?.classList.toggle("hidden", mode !== "all-time" && mode !== "yearly" && mode !== "custom");
    monthlyPanel?.classList.toggle("hidden", mode !== "monthly");
    weeklyPanel?.classList.toggle("hidden", mode !== "weekly");
    dailyPanel?.classList.toggle("hidden", mode !== "daily");

    if (mode === "all-time" || mode === "yearly" || mode === "custom") {
      const filterKey = mode === "yearly"
        ? (this.selectedYear || "all")
        : (mode === "custom" ? this.currentTimeframe : "all");
      const filtered = PulseAnalytics.filterState(this.masterState, filterKey, false);
      this.renderListenNowAllTime(filtered);
    } else if (mode === "monthly") {
      this.renderListenNowMonthly();
    } else if (mode === "weekly") {
      this.renderListenNowWeekly();
    } else if (mode === "daily") {
      this.renderListenNowDaily();
    }
 }

 refreshActiveTab() {
    if (!this.masterState) return;
    const filtered = PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);

    if (this.currentTab === "listen-now") {
      this.updateListenNowSubviews(this.masterTimeMode);
    } else if (this.currentTab === "time-rhythm") {
      this.renderTabTimeRhythm();
    } else if (this.currentTab === "artists") {
      this.renderTabArtists(filtered);
    } else if (this.currentTab === "songs-albums") {
      this.renderTabSongsAlbums(filtered);
    } else if (this.currentTab === "dna-rig") {
      this.renderTabDnaRig(filtered);
    }
 }

 /**
   * Mode A: All-Time View
   */
 renderListenNowAllTime(filtered) {
    const kpis = PulseAnalytics.computeHeroKPIs(filtered);
    const artists = PulseAnalytics.computeArtistLeaderboard(filtered, null);
    const songs = PulseAnalytics.computeSongsAndAlbums(filtered);
    const daily = PulseAnalytics.computeDailyActivity(filtered);
    const cultural = PulseAnalytics.computeCulturalWorldsAndGraph(filtered);
    const loyaltyBinge = PulseAnalytics.computeSongLoyaltyVsBinge(filtered);

    const topSong = songs.topSongs[0] || { title: "Unknown Song", artist: "Unknown Artist", ms: 0, plays: 0 };

    // 1. Vinyl Record Player Showcase Card
    const anthemTitle = document.getElementById("alltime-anthem-title");
    const anthemArtist = document.getElementById("alltime-anthem-artist");
    const anthemStats = document.getElementById("alltime-anthem-stats");
    const anthemArt = document.getElementById("alltime-vinyl-art");
    const playBtn = document.getElementById("alltime-vinyl-play-btn");
    const vinylDisc = document.getElementById("alltime-vinyl-disc");

    if (anthemTitle) anthemTitle.textContent = topSong.title;
    if (anthemArtist) anthemArtist.textContent = topSong.artist;
    if (anthemStats) anthemStats.textContent = this.isPlaysRanked()
      ? `${formatNumber(topSong.plays)} plays • ${(topSong.ms / 3600000).toFixed(1)} hrs`
      : `${(topSong.ms / 3600000).toFixed(1)} hrs • ${formatNumber(topSong.plays)} plays`;

    if (anthemArt && topSong.id) {
      const heroContainer = anthemArt.closest(".vinyl-hero-container");
      anthemArt.setAttribute("data-track-art", topSong.id);
      anthemArt.setAttribute("referrerpolicy", "no-referrer");
      const artUrl = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap, hd => {
        anthemArt.src = hd;
        this.applyArtworkAmbientTint(hd, heroContainer, anthemStats);
      }, { size: "hd" });
      anthemArt.src = artUrl;
      this.applyArtworkAmbientTint(artUrl, heroContainer, anthemStats);
    }

    if (playBtn && topSong.id) {
      playBtn.onclick = e => {
        e.stopPropagation();
        const art = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap);
        const previewUrl = this.masterState.artMap[topSong.id]?.previewUrl || null;
        pulsePlayer.playTrack(topSong, art, previewUrl);
        if (vinylDisc) vinylDisc.classList.remove("paused");
      };
    }

    // 2. Bento 6-Stat Glass Strip
    const statHours = document.getElementById("stat-alltime-hours");
    const statMs = document.getElementById("stat-alltime-ms");
    const statPlays = document.getElementById("stat-alltime-plays");
    const statPartials = document.getElementById("stat-alltime-partials");
    const statTracks = document.getElementById("stat-alltime-tracks");
    const statAlbums = document.getElementById("stat-alltime-albums");
    const statArtists = document.getElementById("stat-alltime-artists");
    const statActiveDays = document.getElementById("stat-alltime-activedays");
    const statRatio = document.getElementById("stat-alltime-ratio");
    const statStreak = document.getElementById("stat-alltime-streak");
    const statLongest = document.getElementById("stat-alltime-longest");

    const totalMinsFormatted = Math.floor(kpis.totalMs / 60000).toLocaleString();
    if (statHours) statHours.textContent = `${kpis.hours.toLocaleString()}h ${kpis.minutes}m`;
    if (statMs) statMs.textContent = `${parseFloat((kpis.totalMs / 3600000).toFixed(1)).toLocaleString()} hours tracked (${totalMinsFormatted} mins)`;
    if (statPlays) statPlays.textContent = kpis.totalPlays.toLocaleString();
    if (statPartials) statPartials.textContent = `${kpis.partialListens.toLocaleString()} skips`;
    if (statTracks) statTracks.textContent = kpis.uniqueTracks.toLocaleString();
    if (statAlbums) statAlbums.textContent = `${kpis.uniqueAlbums.toLocaleString()} albums`;
    if (statArtists) statArtists.textContent = kpis.uniqueArtists.toLocaleString();
    if (statActiveDays) statActiveDays.textContent = `${kpis.activeDaysCount.toLocaleString()} / ${kpis.daysInRange.toLocaleString()}`;
    if (statRatio) statRatio.textContent = `${kpis.activeDaysRatio}% consistency`;
    if (statStreak) statStreak.textContent = `${kpis.currentStreak.toLocaleString()} Days`;
    if (statLongest) statLongest.textContent = `Best: ${kpis.longestStreak.toLocaleString()} days`;

    // 3. Consolidated Listening Horizon Card (Monthly | Daily | Cumulative)
    const hourly = PulseAnalytics.computeHourlyCircadian(filtered);
    const weekly = PulseAnalytics.computeWeeklyBreakdown(filtered);
    const monthlyYearly = PulseAnalytics.computeMonthlyAndYearly(this.masterState, filtered);

    const horizonMode = this._lnHorizonMode || "monthly";
    const hMonthlyBox = document.getElementById("horizon-box-monthly");
    const hDailyBox = document.getElementById("horizon-box-daily");
    const hTitle = document.getElementById("ln-horizon-title");
    const hSub = document.getElementById("ln-horizon-subtitle");
    const metricBtn = document.getElementById("btn-toggle-month-metric");

    if (hMonthlyBox) hMonthlyBox.classList.toggle("hidden", horizonMode !== "monthly");
    if (hDailyBox) hDailyBox.classList.toggle("hidden", horizonMode === "monthly");
    if (metricBtn) metricBtn.classList.toggle("hidden", horizonMode !== "monthly");

    if (horizonMode === "monthly") {
      if (hTitle) hTitle.textContent = this.masterTimeMode === "yearly" ? `${this.selectedYear} Monthly Horizon` : "Monthly Horizon";
      if (hSub) hSub.textContent = "Trajectory across recorded months";
      this.renderMonthlyHorizonChart(monthlyYearly);
    } else if (horizonMode === "cumulative") {
      if (hTitle) hTitle.textContent = "Cumulative Growth";
      if (hSub) hSub.textContent = "Running total listening hours over time";
      let acc = 0;
      const cumSeries = daily.dailySeries.map(d => { acc += d.hours; return { ...d, hours: parseFloat(acc.toFixed(1)) }; });
      this.renderDailyTrendChart({ ...daily, dailySeries: cumSeries });
    } else {
      if (hTitle) hTitle.textContent = "Daily Horizon";
      if (hSub) hSub.textContent = "Daily listening hours with smooth spline curve";
      this.renderDailyTrendChart(daily);
    }

    const hToggle = document.getElementById("ln-horizon-mode-toggle");
    if (hToggle && !hToggle._bound) {
      hToggle._bound = true;
      hToggle.querySelectorAll(".view-toggle-btn").forEach(btn => {
        btn.onclick = () => {
          this._lnHorizonMode = btn.getAttribute("data-horizon");
          hToggle.querySelectorAll(".view-toggle-btn").forEach(b => b.classList.toggle("active", b === btn));
          this.renderListenNowAllTime(PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false));
        };
      });
    }

    const peakBadge = document.getElementById("badge-circadian-peak");
    if (peakBadge) peakBadge.textContent = `Peak: ${formatHour12(hourly.peakHour)} · ${hourly.chronotype}`;

    this.renderCircadianChart(hourly);
    this.renderWeeklyBarsChart(weekly);

    // 3c. Interactive Modules: Top Artists -> Most Streamed Songs, Genre Donut Drill-Down & Milestone Banner
    this.renderArtistExplorerModule(artists, songs, filtered);
    this.renderTasteDonutModule(cultural, filtered);
    this.renderMilestoneBanner(topSong, kpis);

    // 4. All-Time Top 3 Artists Podium
    const podiumEl = document.getElementById("alltime-artists-podium");
    if (podiumEl) {
      podiumEl.innerHTML = artists.podium.map((a, idx) => {
        const topTrackTitle = a.topTracks[0]?.title || "Top Anthem";
        return `
          <div class="glass-card podium-glass-card" data-artist-idx="${idx}">
            <img class="podium-portrait" ${this.artistImgAttrs(a.name)} src="${artEngine.fallbackSvgUri}" alt="${a.name}" />
            <div class="podium-info">
              <span class="podium-rank-tag">#${idx + 1} ARTIST</span>
              <div class="podium-name">${a.name}</div>
              <div class="podium-metric">${this.isPlaysRanked() ? `${formatNumber(a.plays)} plays • ${a.hours} hrs` : `${a.hours} hrs • ${formatNumber(a.plays)} plays`}</div>
              <span class="podium-top-chip" title="${topTrackTitle}">▶ ${topTrackTitle}</span>
            </div>
          </div>
        `;
      }).join("");

      artists.podium.forEach((a, idx) => {
        artEngine.getArtistPortrait(a.name, this.masterState.searchHistory, this.masterState.portraitMap, a.topTracks)
          .then(portrait => {
            const img = podiumEl.querySelector(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`);
            if (img && portrait) img.src = portrait;
          });
      });

      podiumEl.querySelectorAll(".podium-glass-card").forEach((card, idx) => {
        card.onclick = () => this.openArtistDrawer(artists.podium[idx]);
      });
    }

    // 5. On Repeat Top 5 Tracks List
    const repeatList = document.getElementById("on-repeat-tracks-list");
    if (repeatList) {
      repeatList.innerHTML = songs.topSongs.slice(0, 5).map(track => {
        const artUrl = artEngine.getTrackArtworkUrl(track, this.masterState.artMap);
        return `
          <div class="on-repeat-item" data-track-id="${track.id}">
            <img class="on-repeat-art" ${this.artImgAttrs(track.id)} src="${artUrl}" alt="" />
            <div class="on-repeat-info">
              <div class="on-repeat-title">${track.title}</div>
              <div class="on-repeat-artist">${track.artist}</div>
            </div>
            <span class="on-repeat-playcount-pill">${track.plays} plays</span>
          </div>
        `;
      }).join("");

      repeatList.querySelectorAll(".on-repeat-item").forEach(item => {
        const trackId = item.getAttribute("data-track-id");
        const track = songs.topSongs.find(t => t.id === trackId);
        item.onclick = () => {
          if (track) this.openSongDeepDive(track);
        };
      });
    }

    // 6. Sonic Aura Radar / Mood Rose Chart
    this.renderSonicAuraRadar(cultural);

    // 7. Song Loyalty vs. Binge Matrix
    this.renderLoyaltyBingeMatrix(loyaltyBinge);
 }

 renderDailyTrendChart(dailyData) {
    const canvas = document.getElementById("chart-listen-now-daily");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.dailyTrend) this.charts.dailyTrend.destroy();

    const pal = this.getThemePalette();
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, `rgba(${pal.accentRgb}, 0.35)`);
    gradient.addColorStop(1, `rgba(${pal.accentRgb}, 0.0)`);
    let lineStroke = pal.accent;
    if (pal.isMulti) {
      const mLine = ctx.createLinearGradient(0, 0, canvas.width || 600, 0);
      mLine.addColorStop(0, "#FA243C");
      mLine.addColorStop(0.33, "#F59E0B");
      mLine.addColorStop(0.66, "#10B981");
      mLine.addColorStop(1, "#6366F1");
      lineStroke = mLine;
    }

    const labels = dailyData.dailySeries.map(d => this.formatDateShort(d.date));
    const hours = dailyData.dailySeries.map(d => d.hours);

    this.charts.dailyTrend = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            data: hours,
            borderColor: lineStroke,
            backgroundColor: gradient,
            borderWidth: 2.5,
            tension: 0.36,
            fill: true,
            pointRadius: 3,
            pointBackgroundColor: pal.accent,
            pointHoverRadius: 6,
            pointHoverBackgroundColor: pal.tooltipTitle
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            cornerRadius: 10,
            displayColors: false,
            callbacks: {
              label: ctx => ` ${ctx.parsed.y} hrs listened`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter", size: 10 },
              maxTicksLimit: 12
            }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter", size: 10 },
              callback: v => `${v}h`
            }
          }
        }
      }
    });
 }

 renderSonicAuraRadar(culturalData) {
    const canvas = document.getElementById("chart-listen-now-sonic-radar");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.sonicRadar) this.charts.sonicRadar.destroy();

    const pal = this.getThemePalette();
    const labels = culturalData.culturalDistribution.map(c => c.name.split(" ")[0]);
    const values = culturalData.culturalDistribution.map(c => c.percent);

    this.charts.sonicRadar = new Chart(canvas, {
      type: "radar",
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: `rgba(${pal.accentRgb}, 0.25)`,
            borderColor: pal.accent,
            borderWidth: 2,
            pointBackgroundColor: pal.isMulti ? pal.multiPalette.slice(0, labels.length) : pal.accentRose,
            pointBorderColor: pal.tooltipTitle,
            pointHoverBackgroundColor: pal.tooltipTitle,
            pointHoverBorderColor: pal.accent,
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              label: ctx => ` ${ctx.label}: ${ctx.parsed.r}%`
            }
          }
        },
        scales: {
          r: {
            grid: { color: pal.gridColor },
            angleLines: { color: pal.gridColor },
            pointLabels: {
              color: pal.labelColor,
              font: { family: "Inter", size: 11, weight: "500" }
            },
            ticks: {
              display: false,
              backdropColor: "transparent"
            }
          }
        }
      }
    });
 }

 renderLoyaltyBingeMatrix(matrixData) {
    const ritualsEl = document.getElementById("loyalty-rituals-list");
    const obsessionsEl = document.getElementById("loyalty-obsessions-list");

    if (ritualsEl) {
      ritualsEl.innerHTML = matrixData.dailyRituals.map(t => {
        const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
        return `
          <div class="loyalty-item" data-track-id="${t.id}">
            <img class="loyalty-art" ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="loyalty-info">
              <div class="loyalty-title">${t.title}</div>
              <div class="loyalty-artist">${t.artist}</div>
            </div>
            <span class="loyalty-pill loyalty-pill-ritual"> ${t.distinctDays} Days</span>
          </div>
        `;
      }).join("");

      ritualsEl.querySelectorAll(".loyalty-item").forEach(item => {
        const id = item.getAttribute("data-track-id");
        const track = matrixData.dailyRituals.find(x => x.id === id);
        item.onclick = () => { if (track) this.openSongDeepDive(track); };
      });
    }

    if (obsessionsEl) {
      obsessionsEl.innerHTML = matrixData.singleDayObsessions.map(t => {
        const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
        return `
          <div class="loyalty-item" data-track-id="${t.id}">
            <img class="loyalty-art" ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="loyalty-info">
              <div class="loyalty-title">${t.title}</div>
              <div class="loyalty-artist">${t.artist}</div>
            </div>
            <span class="loyalty-pill loyalty-pill-binge"> ${t.bingePct}% in 1 Day</span>
          </div>
        `;
      }).join("");

      obsessionsEl.querySelectorAll(".loyalty-item").forEach(item => {
        const id = item.getAttribute("data-track-id");
        const track = matrixData.singleDayObsessions.find(x => x.id === id);
        item.onclick = () => { if (track) this.openSongDeepDive(track); };
      });
    }
 }

 selectYear(year) {
    this.selectedYear = year;
    this.currentTimeframe = year;
    this.setMasterTimeMode("yearly");
 }

 renderYearlyStrip() {
    const strip = document.getElementById("global-yearly-pills-strip");
    if (!strip) return;

    if (!this.availableYears || this.availableYears.length === 0) {
      if (this.availableDays && this.availableDays.length > 0) {
        this.availableYears = [...new Set(this.availableDays.map(d => d.slice(0, 4)))].sort();
      } else {
        this.availableYears = ["2026"];
      }
    }

    if (!this.selectedYear || !this.availableYears.includes(this.selectedYear)) {
      this.selectedYear = this.availableYears[this.availableYears.length - 1];
    }

    strip.innerHTML = this.availableYears.map(yr => {
      const isActive = this.selectedYear === yr ? "active" : "";
      return `<button class="yearly-pill-btn ${isActive}" data-year="${yr}"> ${yr}</button>`;
    }).join("");

    strip.querySelectorAll(".yearly-pill-btn").forEach(btn => {
      btn.onclick = () => {
        this.selectYear(btn.getAttribute("data-year"));
      };
    });
 }

 selectMonth(month) {
    this.selectedMonth = month;
    this.setMasterTimeMode("monthly");
 }

 rollMonthly(step) {
    const idx = this.availableMonths.indexOf(this.selectedMonth);
    const newIdx = Math.max(0, Math.min(this.availableMonths.length - 1, idx + step));
    if (newIdx !== idx) {
      this.selectMonth(this.availableMonths[newIdx]);
    }
 }

 renderMonthlyStrip() {
    const strips = [
      document.getElementById("global-months-pill-strip"),
      document.getElementById("ln-months-pill-strip")
    ].filter(Boolean);

    strips.forEach(strip => {
      strip.innerHTML = this.availableMonths.map(m => {
        const isActive = this.selectedMonth === m ? "active" : "";
        const label = this.formatMonthShort(m);
        return `<button class="month-pill-btn ${isActive}" data-month="${m}">${label}</button>`;
      }).join("");

      strip.querySelectorAll(".month-pill-btn").forEach(btn => {
        btn.onclick = () => {
          this.selectMonth(btn.getAttribute("data-month"));
        };
      });
    });

    const prevBtns = [
      document.getElementById("btn-global-month-prev"),
      document.getElementById("btn-ln-month-prev")
    ].filter(Boolean);

    const nextBtns = [
      document.getElementById("btn-global-month-next"),
      document.getElementById("btn-ln-month-next")
    ].filter(Boolean);

    const idx = this.availableMonths.indexOf(this.selectedMonth);
    const canPrev = idx > 0;
    const canNext = idx < this.availableMonths.length - 1;

    prevBtns.forEach(btn => {
      btn.disabled = !canPrev;
      btn.style.opacity = canPrev ? "1" : "0.3";
      btn.style.cursor = canPrev ? "pointer" : "not-allowed";
      btn.onclick = () => this.rollMonthly(-1);
    });

    nextBtns.forEach(btn => {
      btn.disabled = !canNext;
      btn.style.opacity = canNext ? "1" : "0.3";
      btn.style.cursor = canNext ? "pointer" : "not-allowed";
      btn.onclick = () => this.rollMonthly(1);
    });

    const monthCalLabel = document.getElementById("global-month-cal-label");
    if (monthCalLabel && this.selectedMonth) {
      monthCalLabel.textContent = this.formatMonthName(this.selectedMonth);
    }

    const monthJumpSelect = document.getElementById("global-month-jump-select");
    if (monthJumpSelect && this.availableMonths && this.availableMonths.length > 0) {
      const years = [...new Set(this.availableMonths.map(m => m.slice(0, 4)))].sort().reverse();
      monthJumpSelect.innerHTML = years.map(yr => {
        const yrMonths = this.availableMonths.filter(m => m.startsWith(yr)).reverse();
        return `<optgroup label="${yr}">${yrMonths.map(m =>
          `<option value="${m}" ${m === this.selectedMonth ? "selected" : ""}>${this.formatMonthName(m)}</option>`
        ).join("")}</optgroup>`;
      }).join("");
      monthJumpSelect.onchange = () => {
        if (monthJumpSelect.value) this.selectMonth(monthJumpSelect.value);
      };
    }
 }

 /**
   * Mode B: Monthly Breakdown View
   */
 renderListenNowMonthly() {
    this.renderMonthlyStrip();

    const indicator = document.getElementById("ln-month-indicator-pill");
    if (indicator) {
      indicator.textContent = this.formatMonthName(this.selectedMonth);
    }

    // Filter data for selected month
    const monthState = PulseAnalytics.filterState(this.masterState, this.selectedMonth, false);
    const monthKpis = PulseAnalytics.computeHeroKPIs(monthState);
    const monthArtists = PulseAnalytics.computeArtistLeaderboard(monthState, null);
    const monthSongs = PulseAnalytics.computeSongsAndAlbums(monthState);

    // Summary Hero Strip
    const hEl = document.getElementById("ln-ms-summary-hours");
    const sEl = document.getElementById("ln-ms-summary-split");
    const aEl = document.getElementById("ln-ms-summary-avghours");
    const pEl = document.getElementById("ln-ms-summary-plays");

    if (hEl) hEl.textContent = `${monthKpis.totalHoursFormatted} hrs`;
    if (sEl) sEl.textContent = `${monthKpis.activeDaysCount} of ${monthKpis.daysInRange} days`;
    if (aEl) aEl.textContent = `${monthKpis.dailyAverageHours}h / day`;
    if (pEl) pEl.textContent = `${monthKpis.totalPlays} plays`;

    // #1 Artist & Song & Album
    const topArtist = monthArtists.podium[0] || { name: "Unknown", hours: 0, plays: 0 };
    const topSong = monthSongs.topSongs[0] || { title: "Unknown", artist: "Unknown", plays: 0 };
    const topAlbum = monthSongs.albumShowcase[0] || { album: "Unknown", primaryArtist: "Unknown", hours: 0 };

    const artistName = document.getElementById("ln-month-artist-name");
    const artistMeta = document.getElementById("ln-month-artist-meta");
    const artistImg = document.getElementById("ln-month-artist-img");

    if (artistName) artistName.textContent = topArtist.name;
    if (artistMeta) artistMeta.textContent = this.isPlaysRanked()
      ? `${formatNumber(topArtist.plays)} plays • ${topArtist.hours} hrs`
      : `${topArtist.hours} hrs • ${formatNumber(topArtist.plays)} plays`;
    if (artistImg && topArtist.name) {
      artistImg.setAttribute("data-artist-portrait", encodeURIComponent(topArtist.name));
      artistImg.setAttribute("referrerpolicy", "no-referrer");
      artEngine.getArtistPortrait(topArtist.name, this.masterState.searchHistory, this.masterState.portraitMap, topArtist.topTracks)
        .then(portrait => { if (portrait) artistImg.src = portrait; });
    }

    const songTitle = document.getElementById("ln-month-song-title");
    const songMeta = document.getElementById("ln-month-song-meta");
    const songImg = document.getElementById("ln-month-song-img");
    const songPlay = document.getElementById("ln-month-song-play-btn");

    if (songTitle) songTitle.textContent = topSong.title;
    if (songMeta) songMeta.textContent = `${topSong.artist} • ${topSong.plays} plays`;
    if (songImg && topSong.id) {
      songImg.setAttribute("data-track-art", topSong.id);
      songImg.setAttribute("referrerpolicy", "no-referrer");
      songImg.src = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap, null, { size: "hd" });
    }
    if (songPlay && topSong.id) {
      songPlay.onclick = e => {
        e.stopPropagation();
        const art = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap);
        const previewUrl = this.masterState.artMap[topSong.id]?.previewUrl || null;
        pulsePlayer.playTrack(topSong, art, previewUrl);
      };
    }

    const albumTitle = document.getElementById("ln-month-album-title");
    const albumMeta = document.getElementById("ln-month-album-meta");
    const albumImg = document.getElementById("ln-month-album-img");

    if (albumTitle) albumTitle.textContent = topAlbum.album;
    if (albumMeta) albumMeta.textContent = `${topAlbum.primaryArtist} • ${topAlbum.hours} hrs`;
    if (albumImg && topAlbum.id) {
      albumImg.src = artEngine.getTrackArtworkUrl(topAlbum, this.masterState.artMap);
    }

    // Day-by-Day Bar Chart
    this.renderMonthDaysChart(monthState);

    // Monthly Cover Art Calendar
    this.renderMonthCoverCalendar(monthState);

    // Top Songs Tracklist of this Month
    const songsList = document.getElementById("ln-month-top-songs-list");
    if (songsList) {
      const maxMs = monthSongs.topSongs[0]?.ms || 1;
      songsList.innerHTML = monthSongs.topSongs.slice(0, 15).map((track, idx) => {
        const art = artEngine.getTrackArtworkUrl(track, this.masterState.artMap);
        const totalMinutes = Math.round(track.ms / 60000);
        const sharePct = Math.min(100, Math.max(4, Math.round((track.ms / maxMs) * 100)));
        return `
          <div class="apple-track-row" data-track-id="${track.id}">
            <span class="track-col-rank">${idx + 1}</span>
            <div class="track-art-box">
              <img ${this.artImgAttrs(track.id)} src="${art}" alt="" />
              <div class="track-hover-play">▶</div>
            </div>
            <div class="track-col-title-artist">
              <div class="track-row-title">${track.title}</div>
              <div class="track-row-artist">${track.artist}</div>
            </div>
            <div class="track-col-album">${track.album || "Single"}</div>
            <div class="track-col-plays-time">
              <span class="track-plays-text">${track.plays} plays • ${totalMinutes}m</span>
              <div class="track-share-bar-bg">
                <div class="track-share-bar-fill" style="width:${sharePct}%"></div>
              </div>
            </div>
          </div>
        `;
      }).join("");

      songsList.querySelectorAll(".apple-track-row").forEach(row => {
        const id = row.getAttribute("data-track-id");
        const track = monthSongs.topSongs.find(t => t.id === id);
        row.onclick = () => { if (track) this.openSongDeepDive(track); };
      });
    }
 }

 renderMonthDaysChart(monthState) {
    const canvas = document.getElementById("chart-ln-monthly-days");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.monthDays) this.charts.monthDays.destroy();

    const [yearStr, mStr] = this.selectedMonth.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(mStr, 10) - 1;
    const totalDays = new Date(year, month + 1, 0).getDate();

    const labels = [];
    const hoursData = [];
    const dateStrings = [];

    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${yearStr}-${mStr.padStart(2, "0")}-${d.toString().padStart(2, "0")}`;
      labels.push(`${d}`);
      dateStrings.push(dateStr);
      const dayData = monthState.dates[dateStr];
      hoursData.push(dayData ? parseFloat((dayData.ms / 3600000).toFixed(2)) : 0);
    }

    const pal = this.getThemePalette();
    this.charts.monthDays = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: hoursData,
            backgroundColor: pal.isMulti
              ? hoursData.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : `rgba(${pal.accentRgb}, 0.82)`,
            hoverBackgroundColor: pal.accentRose,
            borderRadius: 6,
            barThickness: "flex"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (event, elements) => {
          if (elements.length > 0) {
            const index = elements[0].index;
            const clickedDate = dateStrings[index];
            this.selectedDayDate = clickedDate;
            this.setListenNowMode("daily");
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              title: items => `Date: ${dateStrings[items[0].index]}`,
              label: ctx => ` ${ctx.parsed.y} hrs (Click to open Day View)`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 } }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter", size: 10 },
              callback: v => `${v}h`
            }
          }
        }
      }
    });
 }

 renderMonthCoverCalendar(monthState) {
    const grid = document.getElementById("ln-cal-month-days-grid");
    if (!grid) return;

    let monthStr = this.selectedMonth;
    if (!monthStr || monthStr === "all") {
      monthStr = this.availableMonths?.[this.availableMonths.length - 1] || "2026-11";
    }
    if (!monthStr.includes("-")) return;

    const [yearStr, mStr] = monthStr.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(mStr, 10) - 1;

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const totalDays = lastDay.getDate();
    const startDayOfWeek = (firstDay.getDay() + 6) % 7; // Mon=0, Sun=6

    let html = "";
    for (let i = 0; i < startDayOfWeek; i++) {
      html += `<div class="month-cover-cell empty-day"></div>`;
    }

    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${yearStr}-${mStr.padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dayData = monthState.dates ? monthState.dates[dateStr] : null;
      const isSelected = dateStr === this.selectedDayDate ? "selected" : "";

      if (dayData && dayData.ms > 0) {
        const sortedTracks = Array.isArray(dayData.tracks)
          ? [...dayData.tracks].sort((a, b) => (b.ms || 0) - (a.ms || 0))
          : [];
        const topTrack = sortedTracks.length > 0 ? sortedTracks[0] : null;
        const artUrl = topTrack ? artEngine.getTrackArtworkUrl(topTrack, this.masterState.artMap) : "";
        const mins = Math.round(dayData.ms / 60000);
        const topTitle = topTrack && topTrack.title ? ` • #1: ${topTrack.title}` : "";

        html += `
          <div class="month-cover-cell ${isSelected}" data-date="${dateStr}" title="${dateStr}: ${mins}m (${dayData.plays || 0} plays)${topTitle} - Click to inspect day">
            ${artUrl ? `<img class="month-cell-bg-art" src="${artUrl}" alt="" />` : `<div class="month-cell-bg-art" style="background:rgba(250,36,60,0.18);"></div>`}
            <span class="month-cell-day-num">${day}</span>
            <span class="month-cell-min-badge">${mins}m</span>
          </div>
        `;
      } else {
        html += `
          <div class="month-cover-cell ${isSelected}" data-date="${dateStr}">
            <span class="month-cell-day-num" style="background:transparent; color:rgba(255,255,255,0.4);">${day}</span>
          </div>
        `;
      }
    }

    grid.innerHTML = html;

    grid.querySelectorAll(".month-cover-cell[data-date]").forEach(cell => {
      cell.onclick = () => {
        const dateStr = cell.getAttribute("data-date");
        this.selectedDayDate = dateStr;
        this.setListenNowMode("daily");
      };
    });
 }

 // =========================================================================
 // WEEKLY BREAKDOWN & ROLLING CAROUSEL METHODS
 // =========================================================================

 renderWeeklyStrip() {
    const strips = [
      document.getElementById("global-weekly-pills-strip")
    ].filter(Boolean);

    if (strips.length === 0 || !this.availableWeeks || this.availableWeeks.length === 0) return;

    const totalWeeks = this.availableWeeks.length;
    const windowSize = Math.min(5, totalWeeks);

    if (this.weeklyWindowStart > totalWeeks - windowSize) {
      this.weeklyWindowStart = Math.max(0, totalWeeks - windowSize);
    }
    if (this.weeklyWindowStart < 0) {
      this.weeklyWindowStart = 0;
    }

    if (!this.selectedWeekKey || !this.availableWeeks.some(w => w.key === this.selectedWeekKey)) {
      this.selectedWeekKey = this.availableWeeks[totalWeeks - 1].key;
    }

    const selIdx = this.availableWeeks.findIndex(w => w.key === this.selectedWeekKey);
    if (selIdx >= 0) {
      if (selIdx < this.weeklyWindowStart) {
        this.weeklyWindowStart = selIdx;
      } else if (selIdx >= this.weeklyWindowStart + windowSize) {
        this.weeklyWindowStart = selIdx - windowSize + 1;
      }
    }

    const visibleWeeks = this.availableWeeks.slice(this.weeklyWindowStart, this.weeklyWindowStart + windowSize);

    strips.forEach(strip => {
      strip.innerHTML = visibleWeeks.map(w => {
        const isActive = w.key === this.selectedWeekKey;
        // Compute total hours for pill badge
        let weekMs = 0;
        if (this.masterState && this.masterState.dayLedger && Object.keys(this.masterState.dayLedger).length > 0) {
          for (const [d, l] of Object.entries(this.masterState.dayLedger)) {
            if (d >= w.start && d <= w.end) weekMs += l.ms || 0;
          }
        } else if (this.masterState && this.masterState.tracks) {
          for (const t of this.masterState.tracks) {
            if (t.days) {
              for (const [d, val] of Object.entries(t.days)) {
                if (d >= w.start && d <= w.end) weekMs += val.ms || 0;
              }
            }
          }
        }
        if (weekMs === 0 && this.masterState && this.masterState.monthly) {
          for (const m of this.masterState.monthly) {
            if (m.days) {
              for (const [d, val] of Object.entries(m.days)) {
                if (d >= w.start && d <= w.end) weekMs += val.ms || 0;
              }
            }
          }
        }
        const hrs = (weekMs / 3600000).toFixed(1);

        return `
          <button class="weekly-active-pill ${isActive ? "active" : ""}" data-week-key="${w.key}" title="${w.label}: ${hrs}h">
            <span class="daily-pill-date">${w.label}</span>
            <span class="daily-pill-badge">${hrs}h</span>
          </button>
        `;
      }).join("");

      strip.querySelectorAll(".weekly-active-pill").forEach(pill => {
        pill.onclick = () => {
          const key = pill.getAttribute("data-week-key");
          this.selectWeek(key);
        };
      });
    });

    const indicator = document.getElementById("global-week-page-indicator");
    if (indicator) {
      const currentNum = selIdx >= 0 ? selIdx + 1 : 1;
      indicator.textContent = `${currentNum} of ${totalWeeks}`;
    }

    const weekJumpSelect = document.getElementById("global-week-jump-select");
    if (weekJumpSelect && this.availableWeeks.length > 0) {
      const byMonth = new Map();
      [...this.availableWeeks].reverse().forEach(w => {
        const mKey = w.start.slice(0, 7);
        if (!byMonth.has(mKey)) byMonth.set(mKey, []);
        byMonth.get(mKey).push(w);
      });
      let optHtml = "";
      byMonth.forEach((weeks, mKey) => {
        optHtml += `<optgroup label="${this.formatMonthName(mKey)}">`;
        weeks.forEach(w => {
          optHtml += `<option value="${w.key}" ${w.key === this.selectedWeekKey ? "selected" : ""}>${w.label}</option>`;
        });
        optHtml += `</optgroup>`;
      });
      weekJumpSelect.innerHTML = optHtml;
      weekJumpSelect.onchange = () => {
        if (weekJumpSelect.value) this.selectWeek(weekJumpSelect.value);
      };
    }

    const prevBtns = [
      document.getElementById("btn-global-week-prev")
    ].filter(Boolean);

    const nextBtns = [
      document.getElementById("btn-global-week-next")
    ].filter(Boolean);

    const canPrev = selIdx > 0;
    const canNext = selIdx !== -1 && selIdx < totalWeeks - 1;

    prevBtns.forEach(btn => {
      btn.disabled = !canPrev;
      btn.style.opacity = canPrev ? "1" : "0.3";
      btn.style.cursor = canPrev ? "pointer" : "not-allowed";
      btn.onclick = () => this.stepWeek(-1);
    });

    nextBtns.forEach(btn => {
      btn.disabled = !canNext;
      btn.style.opacity = canNext ? "1" : "0.3";
      btn.style.cursor = canNext ? "pointer" : "not-allowed";
      btn.onclick = () => this.stepWeek(1);
    });
 }

 stepWeek(direction) {
    if (!this.availableWeeks || this.availableWeeks.length === 0) return;
    const selIdx = this.availableWeeks.findIndex(w => w.key === this.selectedWeekKey);
    const targetIdx = Math.max(0, Math.min(this.availableWeeks.length - 1, (selIdx === -1 ? 0 : selIdx) + direction));
    if (targetIdx !== selIdx && targetIdx >= 0) {
      this.selectWeek(this.availableWeeks[targetIdx].key);
    }
 }

 rollWeeklyWindow(step) {
    this.stepWeek(step > 0 ? 1 : -1);
 }

 selectWeek(weekKey) {
    this.selectedWeekKey = weekKey;
    const selIdx = this.availableWeeks ? this.availableWeeks.findIndex(w => w.key === weekKey) : -1;
    if (selIdx !== -1) {
      const windowSize = Math.min(5, this.availableWeeks.length);
      const maxStart = Math.max(0, this.availableWeeks.length - windowSize);
      if (selIdx < this.weeklyWindowStart) {
        this.weeklyWindowStart = selIdx;
      } else if (selIdx >= this.weeklyWindowStart + windowSize) {
        this.weeklyWindowStart = Math.min(maxStart, selIdx - windowSize + 1);
      }
    }
    this.setMasterTimeMode("weekly");
 }

 /**
   * Mode C: Weekly Breakdown View
   */
 renderListenNowWeekly() {
    this.renderWeeklyStrip();

    if (!this.masterState || !this.selectedWeekKey) return;

    const weekData = PulseAnalytics.computeWeekBreakdown(this.masterState, this.selectedWeekKey);
    if (!weekData) return;

    // 1. Weekly Hero KPI Strip
    const tTimeEl = document.getElementById("stat-week-total-time");
    const tMinsEl = document.getElementById("stat-week-exact-mins");
    const tPlaysEl = document.getElementById("stat-week-total-plays");
    const tSongsEl = document.getElementById("stat-week-unique-songs");
    const topSongTitleEl = document.getElementById("stat-week-top-song-title");
    const topSongMetaEl = document.getElementById("stat-week-top-song-meta");
    const topArtistNameEl = document.getElementById("stat-week-top-artist-name");
    const topArtistMetaEl = document.getElementById("stat-week-top-artist-meta");

    if (tTimeEl) tTimeEl.textContent = `${weekData.totalHours}h ${weekData.totalMinutes % 60}m`;
    if (tMinsEl) tMinsEl.textContent = `${weekData.totalMinutes} tracked mins`;
    if (tPlaysEl) tPlaysEl.textContent = `${weekData.totalPlays}`;
    if (tSongsEl) tSongsEl.textContent = `${weekData.weekTracks.length}`;

    if (topSongTitleEl) topSongTitleEl.textContent = weekData.topSong ? weekData.topSong.title : "—";
    if (topSongMetaEl) topSongMetaEl.textContent = weekData.topSong ? `${weekData.topSong.artist} • ${weekData.topSong.weekPlays} plays` : "0 plays";

    if (topArtistNameEl) topArtistNameEl.textContent = weekData.topArtist ? weekData.topArtist.name : "—";
    if (topArtistMetaEl) topArtistMetaEl.textContent = weekData.topArtist ? `${weekData.topArtist.hours} hrs • ${weekData.topArtist.plays} plays` : "0 hrs";

    // 2. Top 3 Hero Cards Row
    const artistName = document.getElementById("ln-week-artist-name");
    const artistMeta = document.getElementById("ln-week-artist-meta");
    const artistImg = document.getElementById("ln-week-artist-img");

    if (artistName) artistName.textContent = weekData.topArtist ? weekData.topArtist.name : "—";
    if (artistMeta) artistMeta.textContent = weekData.topArtist ? `${weekData.topArtist.hours} hrs • ${weekData.topArtist.plays} plays` : "0 hrs";
    if (artistImg && weekData.topArtist) {
      artistImg.setAttribute("data-artist-portrait", encodeURIComponent(weekData.topArtist.name));
      artistImg.setAttribute("referrerpolicy", "no-referrer");
      artEngine.getArtistPortrait(weekData.topArtist.name, this.masterState.searchHistory, this.masterState.portraitMap, weekData.topArtist.tracks)
        .then(portrait => { if (portrait) artistImg.src = portrait; });
    }

    const songTitle = document.getElementById("ln-week-song-title");
    const songMeta = document.getElementById("ln-week-song-meta");
    const songImg = document.getElementById("ln-week-song-img");
    const songPlay = document.getElementById("ln-week-song-play-btn");

    if (songTitle) songTitle.textContent = weekData.topSong ? weekData.topSong.title : "—";
    if (songMeta) songMeta.textContent = weekData.topSong ? `${weekData.topSong.artist} • ${weekData.topSong.weekPlays} plays` : "0 plays";
    if (songImg && weekData.topSong) {
      songImg.setAttribute("data-track-art", weekData.topSong.id || "");
      songImg.setAttribute("referrerpolicy", "no-referrer");
      songImg.src = artEngine.getTrackArtworkUrl(weekData.topSong, this.masterState.artMap, null, { size: "hd" });
    }
    if (songPlay && weekData.topSong) {
      songPlay.onclick = e => {
        e.stopPropagation();
        const art = artEngine.getTrackArtworkUrl(weekData.topSong, this.masterState.artMap);
        const previewUrl = this.masterState.artMap[weekData.topSong.id]?.previewUrl || null;
        pulsePlayer.playTrack(weekData.topSong, art, previewUrl);
      };
    }

    const albumTitle = document.getElementById("ln-week-album-title");
    const albumMeta = document.getElementById("ln-week-album-meta");
    const albumImg = document.getElementById("ln-week-album-img");

    if (albumTitle) albumTitle.textContent = weekData.topAlbum ? weekData.topAlbum.name : "—";
    if (albumMeta) albumMeta.textContent = weekData.topAlbum ? `${weekData.topAlbum.artist} • ${weekData.topAlbum.hours} hrs` : "0 hrs";
    if (albumImg && weekData.topAlbum) {
      albumImg.src = artEngine.getTrackArtworkUrl(weekData.topAlbum, this.masterState.artMap);
    }

    // 3. Render 7-Day Mon-Sun Bar Chart
    this.renderWeeklyDaysChart(weekData);

    // 4. Render Top Anthems of Week Tracklist
    const weekSongsList = document.getElementById("ln-week-top-songs-list");
    if (weekSongsList) {
      const maxMs = weekData.weekTracks[0]?.weekMs || 1;
      weekSongsList.innerHTML = weekData.weekTracks.slice(0, 15).map((track, idx) => {
        const art = artEngine.getTrackArtworkUrl(track, this.masterState.artMap);
        const totalMinutes = Math.round(track.weekMs / 60000);
        const sharePct = Math.min(100, Math.max(4, Math.round((track.weekMs / maxMs) * 100)));
        return `
          <div class="apple-track-row" data-track-id="${track.id}">
            <span class="track-col-rank">${idx + 1}</span>
            <div class="track-art-box">
              <img ${this.artImgAttrs(track.id)} src="${art}" alt="" />
              <div class="track-hover-play">▶</div>
            </div>
            <div class="track-col-title-artist">
              <div class="track-row-title">${track.title}</div>
              <div class="track-row-artist">${track.artist}</div>
            </div>
            <div class="track-col-album">${track.album || "Single"}</div>
            <div class="track-col-plays-time">
              <span class="track-plays-text">${track.weekPlays} plays • ${totalMinutes}m</span>
              <div class="track-share-bar-bg">
                <div class="track-share-bar-fill" style="width:${sharePct}%"></div>
              </div>
            </div>
          </div>
        `;
      }).join("");

      weekSongsList.querySelectorAll(".apple-track-row").forEach(row => {
        const id = row.getAttribute("data-track-id");
        const track = weekData.weekTracks.find(t => t.id === id);
        row.onclick = () => { if (track) this.openSongDeepDive(track); };
      });
    }
 }

 renderWeeklyDaysChart(weekData) {
    const canvas = document.getElementById("chart-ln-weekly-days");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.weeklyDays) {
      this.charts.weeklyDays.destroy();
    }

    const labels = weekData.days.map(d => `${d.dayName} (${this.formatDateShort(d.date)})`);
    const hoursData = weekData.days.map(d => d.hours);

    const pal = this.getThemePalette();
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, `rgba(${pal.accentRgb}, 0.95)`);
    gradient.addColorStop(1, `rgba(${pal.accentRgb}, 0.35)`);

    this.charts.weeklyDays = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          data: hoursData,
          backgroundColor: pal.isMulti
            ? hoursData.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
            : gradient,
          borderRadius: 8,
          borderSkipped: false,
          maxBarThickness: 38
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: pal.accent,
            bodyColor: pal.tooltipBody,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            padding: 12,
            cornerRadius: 12,
            callbacks: {
              label: ctx => `Listening: ${ctx.raw}h (${weekData.days[ctx.dataIndex]?.plays || 0} plays • Click to open Day View)`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.labelColor, font: { size: 11.5, family: "Inter" } }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              callback: val => val + "h",
              font: { size: 10.5, family: "Inter" }
            }
          }
        },
        onClick: (_, elements) => {
          if (elements.length > 0) {
            const idx = elements[0].index;
            const clickedDay = weekData.days[idx];
            if (clickedDay && this.availableDays.includes(clickedDay.date)) {
              this.selectedDayDate = clickedDay.date;
              this.setMasterTimeMode("daily");
            }
          }
        }
      }
    });
 }

 selectDate(dateStr) {
    this.selectedDayDate = dateStr;
    const selIdx = this.availableDays ? this.availableDays.indexOf(dateStr) : -1;
    if (selIdx !== -1) {
      const maxStart = Math.max(0, this.availableDays.length - 5);
      if (selIdx < this.dailyWindowStart) {
        this.dailyWindowStart = selIdx;
      } else if (selIdx >= this.dailyWindowStart + 5) {
        this.dailyWindowStart = Math.min(maxStart, selIdx - 4);
      }
    }
    this.setMasterTimeMode("daily");
 }

 stepDay(direction) {
    if (!this.availableDays || this.availableDays.length === 0) return;
    const selIdx = this.availableDays.indexOf(this.selectedDayDate);
    const targetIdx = Math.max(0, Math.min(this.availableDays.length - 1, (selIdx === -1 ? 0 : selIdx) + direction));
    if (targetIdx !== selIdx && targetIdx >= 0) {
      this.selectDate(this.availableDays[targetIdx]);
    }
 }

 renderDailyStrip() {
    const strips = [
      document.getElementById("global-daily-pills-strip"),
      document.getElementById("ln-daily-pills-strip")
    ].filter(Boolean);

    const badge = document.getElementById("global-master-mode-meta-badge") || document.getElementById("master-mode-meta-badge");
    const prevDayBtns = [
      document.getElementById("btn-global-day-prev"),
      document.getElementById("btn-ln-day-prev")
    ].filter(Boolean);

    const nextDayBtns = [
      document.getElementById("btn-global-day-next"),
      document.getElementById("btn-ln-day-next")
    ].filter(Boolean);

    const pageIndicators = [
      document.getElementById("global-day-page-indicator"),
      document.getElementById("ln-day-page-indicator")
    ].filter(Boolean);

    if (!this.availableDays || this.availableDays.length === 0) {
      if (badge) badge.textContent = "Daily Breakdown • No Data Available";
      return;
    }

    const totalDays = this.availableDays.length;
    const maxStart = Math.max(0, totalDays - 5);

    // Default to latest date if not set or invalid
    if (!this.selectedDayDate || !this.availableDays.includes(this.selectedDayDate)) {
      this.selectedDayDate = this.availableDays[totalDays - 1];
    }

    const selIdx = this.availableDays.indexOf(this.selectedDayDate);

    // Keep window aligned so that selectedDayDate is always visible inside the 5 dates
    if (this.dailyWindowStart === undefined) {
      this.dailyWindowStart = maxStart;
    } else if (selIdx !== -1) {
      if (selIdx < this.dailyWindowStart) {
        this.dailyWindowStart = selIdx;
      } else if (selIdx >= this.dailyWindowStart + 5) {
        this.dailyWindowStart = selIdx - 4;
      }
    }
    this.dailyWindowStart = Math.min(maxStart, Math.max(0, this.dailyWindowStart));

    if (badge && this.selectedDayDate) {
      badge.textContent = `Daily Breakdown • ${this.formatDateLong(this.selectedDayDate)}`;
    }

    // Get the exact 5 dates for the current window
    const visibleDays = this.availableDays.slice(this.dailyWindowStart, this.dailyWindowStart + 5);

    strips.forEach(strip => {
      strip.innerHTML = visibleDays.map(dateStr => {
        const isActive = this.selectedDayDate === dateStr ? "active" : "";
        let dayMs = 0;
        if (this.masterState && this.masterState.dayLedger && this.masterState.dayLedger[dateStr]) {
          dayMs = this.masterState.dayLedger[dateStr].ms || 0;
        } else if (this.masterState && this.masterState.tracks) {
          for (const t of this.masterState.tracks) {
            if (t.days && t.days[dateStr]) dayMs += t.days[dateStr].ms || 0;
          }
        }
        if (dayMs === 0 && this.masterState && this.masterState.monthly) {
          const mPrefix = dateStr.slice(0, 7);
          for (const m of this.masterState.monthly) {
            if (m.month === mPrefix && m.days && m.days[dateStr]) {
              dayMs += m.days[dateStr].ms || 0;
            }
          }
        }
        const hours = (dayMs / 3600000).toFixed(1);
        const shortDate = this.formatDateShort(dateStr);

        return `
          <button class="daily-active-pill ${isActive}" data-date="${dateStr}" title="${dateStr}: ${hours}h">
            <span class="daily-pill-date">${shortDate}</span>
            <span class="daily-pill-badge">${hours}h</span>
          </button>
        `;
      }).join("");

      strip.querySelectorAll(".daily-active-pill").forEach(btn => {
        btn.onclick = () => {
          this.selectDate(btn.getAttribute("data-date"));
        };
      });

      // Natural mouse wheel rolling support (rolls by 5 dates)
      if (!strip._rollAttached) {
        strip._rollAttached = true;
        let isRolling = false;
        strip.addEventListener("wheel", e => {
          e.preventDefault();
          if (isRolling) return;
          const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(delta) > 15) {
            isRolling = true;
            this.rollDailyWindow(delta > 0 ? 5 : -5);
            setTimeout(() => { isRolling = false; }, 320);
          }
        }, { passive: false });

        // Natural touch swipe rolling on mobile (swipes left/right by 5 dates)
        let touchStartX = 0;
        let touchStartY = 0;
        strip.addEventListener("touchstart", e => {
          if (e.touches.length > 0) {
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
          }
        }, { passive: true });

        strip.addEventListener("touchend", e => {
          if (e.changedTouches.length > 0) {
            const dx = e.changedTouches[0].clientX - touchStartX;
            const dy = e.changedTouches[0].clientY - touchStartY;
            if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) {
              this.rollDailyWindow(dx < 0 ? 5 : -5);
            }
          }
        }, { passive: true });
      }
    });

    const canPrev = selIdx > 0;
    const canNext = selIdx !== -1 && selIdx < totalDays - 1;

    prevDayBtns.forEach(btn => {
      btn.disabled = !canPrev;
      btn.style.opacity = canPrev ? "1" : "0.3";
      btn.style.cursor = canPrev ? "pointer" : "not-allowed";
      btn.onclick = () => this.stepDay(-1);
    });

    nextDayBtns.forEach(btn => {
      btn.disabled = !canNext;
      btn.style.opacity = canNext ? "1" : "0.3";
      btn.style.cursor = canNext ? "pointer" : "not-allowed";
      btn.onclick = () => this.stepDay(1);
    });

    pageIndicators.forEach(pi => {
      const currentNum = selIdx >= 0 ? selIdx + 1 : 1;
      pi.textContent = `${currentNum} of ${totalDays}`;
    });

    // Multi-year Fast Date Jump Controls
    const datePicker = document.getElementById("global-day-date-picker");
    if (datePicker) {
      datePicker.min = this.availableDays[0];
      datePicker.max = this.availableDays[totalDays - 1];
      if (this.selectedDayDate) datePicker.value = this.selectedDayDate;
      datePicker.onchange = () => {
        if (datePicker.value) this.selectDate(datePicker.value);
      };
    }

    const dayMonthJump = document.getElementById("global-day-month-jump");
    if (dayMonthJump && this.availableMonths && this.availableMonths.length > 0) {
      const currentMonthPrefix = (this.selectedDayDate || "").slice(0, 7);
      const years = [...new Set(this.availableMonths.map(m => m.slice(0, 4)))].sort().reverse();
      dayMonthJump.innerHTML = `<option value="">Jump to Month…</option>` + years.map(yr => {
        const yrMonths = this.availableMonths.filter(m => m.startsWith(yr)).reverse();
        return `<optgroup label="${yr}">${yrMonths.map(m =>
          `<option value="${m}" ${m === currentMonthPrefix ? "selected" : ""}>${this.formatMonthName(m)}</option>`
        ).join("")}</optgroup>`;
      }).join("");
      dayMonthJump.onchange = () => {
        const m = dayMonthJump.value;
        if (!m) return;
        const matchingDays = this.availableDays.filter(d => d.startsWith(m));
        if (matchingDays.length > 0) {
          this.selectDate(matchingDays[matchingDays.length - 1]);
        }
      };
    }

    const latestBtn = document.getElementById("btn-global-day-latest");
    if (latestBtn) {
      const latestDate = this.availableDays[totalDays - 1];
      const isLatest = this.selectedDayDate === latestDate;
      latestBtn.disabled = isLatest;
      latestBtn.style.opacity = isLatest ? "0.45" : "1";
      latestBtn.onclick = () => this.selectDate(latestDate);
    }
 }

 /**
   * Mode D: Daily Deep-Dive View (Listen Now Tab Content)
   */
 renderListenNowDaily() {
    this.renderDailyStrip();

    if (!this.availableDays || this.availableDays.length === 0) {
      const tracklistRows = document.getElementById("ln-day-tracklist-rows");
      if (tracklistRows) {
        tracklistRows.innerHTML = `
          <div style="padding: 32px 16px; text-align: center; color: var(--text-secondary); font-size: 14px;">
            No daily listening logs found. Upload a raw BitChord backup to explore daily stats.
          </div>
        `;
      }
      return;
    }

    // Compute Day Breakdown
    const dayData = PulseAnalytics.computeDayBreakdown(this.masterState, this.selectedDayDate);
    if (!dayData) return;

    // Day Hero KPI Strip
    const timeEl = document.getElementById("stat-day-total-time");
    const secondsEl = document.getElementById("stat-day-exact-seconds");
    const playsEl = document.getElementById("stat-day-total-plays");
    const songsEl = document.getElementById("stat-day-unique-songs");
    const topSongTitleEl = document.getElementById("stat-day-top-song-title");
    const topSongMetaEl = document.getElementById("stat-day-top-song-meta");
    const topArtistNameEl = document.getElementById("stat-day-top-artist-name");
    const topArtistMetaEl = document.getElementById("stat-day-top-artist-meta");

    if (timeEl) timeEl.textContent = dayData.formattedTime;
    if (secondsEl) secondsEl.textContent = `${(dayData.totalMs / 3600000).toFixed(2)} hours tracked`;
    if (playsEl) playsEl.textContent = dayData.totalPlays.toLocaleString();
    if (songsEl) songsEl.textContent = `${dayData.uniqueSongs} songs`;
    if (topSongTitleEl) topSongTitleEl.textContent = dayData.topSong?.title || "—";
    if (topSongMetaEl) topSongMetaEl.textContent = dayData.topSong ? `${dayData.topSong.totalMinutes || 0}m • ${dayData.topSong.dayPlays || 0} plays` : "No plays";
    if (topArtistNameEl) topArtistNameEl.textContent = dayData.topArtist?.name || "—";
    if (topArtistMetaEl) topArtistMetaEl.textContent = dayData.topArtist ? `${dayData.topArtist.minutes || 0} mins • ${dayData.topArtist.percent || 0}% of day` : "No plays";

    // 24-Hour Hourly Activity Graph for That Day
    this.renderDailyHourlyChart(dayData);

    // Toggle button for projected vs exact
    const toggleBtn = document.getElementById("btn-toggle-day-hourly-mode");
    if (toggleBtn) {
      toggleBtn.textContent = this.dayHourlyMode === "projected" 
        ? "Mode: Exact + Circadian Projected" 
        : "Mode: Confirmed Timestamps Only";
      toggleBtn.onclick = () => {
        this.dayHourlyMode = this.dayHourlyMode === "projected" ? "exact" : "projected";
        this.renderDailyHourlyChart(dayData);
      };
    }

    // Top Artists of the Day
    const artistsGrid = document.getElementById("ln-day-artists-grid");
    if (artistsGrid) {
      if (dayData.topArtists.length === 0) {
        artistsGrid.innerHTML = `
          <div style="padding: 24px; text-align: center; color: var(--text-tertiary); grid-column: 1/-1;">
            No artist activity recorded on this day.
          </div>
        `;
      } else {
        artistsGrid.innerHTML = dayData.topArtists.slice(0, 6).map((a, idx) => `
          <div class="day-artist-card" data-artist-idx="${idx}" data-artist-name="${encodeURIComponent(a.name)}">
            <div class="day-artist-art-wrap">
              <img class="day-artist-art" data-artist-portrait="${encodeURIComponent(a.name)}" src="https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=150" alt="${a.name}" />
              <span class="day-artist-rank-badge">#${idx + 1}</span>
            </div>
            <div class="day-artist-info">
              <div class="day-artist-name">${a.name}</div>
              <div class="day-artist-meta">${a.minutes} mins • ${a.percent}% of day</div>
            </div>
          </div>
        `).join("");

        dayData.topArtists.slice(0, 6).forEach(a => {
          artEngine.getArtistPortrait(a.name, this.masterState.searchHistory, this.masterState.portraitMap)
            .then(portrait => {
              const img = artistsGrid.querySelector(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`);
              if (img && portrait) img.src = portrait;
            });
        });

        artistsGrid.querySelectorAll(".day-artist-card").forEach(card => {
          const idx = parseInt(card.getAttribute("data-artist-idx"), 10);
          const artist = dayData.topArtists[idx];
          if (artist) {
            const fullLeaderboard = PulseAnalytics.computeArtistLeaderboard(this.masterState, "primary");
            const fullArtist = fullLeaderboard.leaderboard.find(x => x.name === artist.name) || {
              name: artist.name,
              hours: artist.hours,
              plays: artist.plays,
              uniqueTracksCount: artist.tracksCount || 1,
              topTracks: artist.tracks || []
            };
            card.onclick = () => this.openArtistDrawer(fullArtist);
          }
        });
      }
    }

    // Complete Tracklist of the Day
    const tracklistRows = document.getElementById("ln-day-tracklist-rows");
    if (tracklistRows) {
      if (dayData.tracks.length === 0) {
        const recentDays = this.availableDays.slice(-4).reverse();
        tracklistRows.innerHTML = `
          <div style="padding: 32px 16px; text-align: center; color: var(--text-secondary);">
            <div style="font-size: 14px; margin-bottom: 12px;">No tracks recorded on ${this.formatDateLong(this.selectedDayDate)}.</div>
            <div style="font-size: 12px; color: var(--text-tertiary); margin-bottom: 16px;">Jump to nearest active listening days:</div>
            <div style="display: flex; gap: 8px; justify-content: center; flex-wrap: wrap;">
              ${recentDays.map(d => `<button class="btn-sidebar-secondary btn-quick-jump-day" data-date="${d}" style="width:auto; padding:6px 14px;">${this.formatDateShort(d)}</button>`).join("")}
            </div>
          </div>
        `;
        tracklistRows.querySelectorAll(".btn-quick-jump-day").forEach(btn => {
          btn.onclick = () => {
            this.selectedDayDate = btn.getAttribute("data-date");
            this.renderListenNowDaily();
          };
        });
      } else {
        const maxMs = dayData.tracks[0]?.dayMs || 1;
        tracklistRows.innerHTML = dayData.tracks.map((t, idx) => {
          const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
          const sharePct = Math.min(100, Math.max(4, Math.round((t.dayMs / maxMs) * 100)));
          return `
            <div class="apple-track-row" data-track-id="${t.id}">
              <span class="track-col-rank">${idx + 1}</span>
              <div class="track-art-box">
                <img ${this.artImgAttrs(t.id)} src="${art}" alt="" />
                <div class="track-hover-play">▶</div>
              </div>
              <div class="track-col-title-artist">
                <div class="track-row-title">${t.title}</div>
                <div class="track-row-artist">${t.artist}</div>
              </div>
              <div class="track-col-album">${t.album || "Single"}</div>
              <div class="track-col-plays-time">
                <span class="track-plays-text">${t.dayPlays} plays • ${t.totalMinutes}m ${t.seconds}s</span>
                <div class="track-share-bar-bg">
                  <div class="track-share-bar-fill" style="width:${sharePct}%"></div>
                </div>
              </div>
            </div>
          `;
        }).join("");

        tracklistRows.querySelectorAll(".apple-track-row").forEach(row => {
          const id = row.getAttribute("data-track-id");
          const track = dayData.tracks.find(x => x.id === id);
          row.onclick = () => { if (track) this.openSongDeepDive(track); };
        });
      }
    }
 }

 rollDailyWindow(step) {
    this.stepDay(step > 0 ? 1 : -1);
 }

 renderDailyHourlyChart(dayData) {
    const canvas = document.getElementById("chart-ln-daily-hourly");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.dailyHourly) this.charts.dailyHourly.destroy();

    const subtitle = document.getElementById("ln-day-chart-subtitle");
    if (subtitle) {
      subtitle.textContent = this.dayHourlyMode === "projected"
        ? `Hourly duration from 00:00 to 23:00 on ${dayData.dateStr} (Weighted by Circadian Profile)`
        : `Confirmed play events from 00:00 to 23:00 on ${dayData.dateStr}`;
    }

    const labels = Array.from({ length: 24 }, (_, i) => `${i.toString().padStart(2, "0")}:00`);
    const isProjected = this.dayHourlyMode === "projected";
    const dataValues = isProjected ? dayData.projectedHourlyHours : dayData.exactHourlyPlays;

    const pal = this.getThemePalette();
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, `rgba(${pal.accentRgb}, 0.4)`);
    gradient.addColorStop(1, `rgba(${pal.accentRgb}, 0.0)`);

    this.charts.dailyHourly = new Chart(canvas, {
      type: isProjected ? "line" : "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            borderColor: pal.accent,
            backgroundColor: isProjected ? gradient : (pal.isMulti ? dataValues.map((_, i) => pal.multiPalette[i % pal.multiPalette.length]) : `rgba(${pal.accentRgb}, 0.8)`),
            borderWidth: 2,
            tension: 0.38,
            fill: isProjected,
            pointRadius: isProjected ? 3 : 0,
            borderRadius: isProjected ? 0 : 6
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              label: ctx => isProjected ? ` ${ctx.parsed.y} hrs listened` : ` ${ctx.parsed.y} plays`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 }, maxTicksLimit: 12 }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter", size: 10 },
              callback: v => isProjected ? `${v}h` : v
            }
          }
        }
      }
    });
 }

 /**
   * =========================================================================
   * TAB 2: Time & Rhythm (GitHub Heatmap Matrix with Dynamic Tiers & Legend)
   * =========================================================================
   */
 renderTabTimeRhythm() {
    this.renderTimeNavigatorBar();

    // Sync view mode toggle pill buttons
    document.querySelectorAll("#heatmap-view-toggle .view-toggle-btn").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-view") === this.heatmapViewMode);
    });

    // Render Heatmap Year Selector Pills
    const yearSelector = document.getElementById("heatmap-year-selector");
    if (yearSelector && this.availableYears && this.availableYears.length > 0) {
      const activeYr = this.heatmapYear || this.availableYears[this.availableYears.length - 1];
      yearSelector.innerHTML = this.availableYears.map(yr => {
        const isActive = activeYr === yr ? "active" : "";
        return `<button class="heatmap-year-pill ${isActive}" data-year="${yr}"> ${yr}</button>`;
      }).join("");

      yearSelector.querySelectorAll(".heatmap-year-pill").forEach(btn => {
        btn.onclick = () => {
          this.heatmapYear = btn.getAttribute("data-year");
          this.renderTabTimeRhythm();
        };
      });
    }

    const currentYear = this.heatmapYear || (this.availableYears?.[this.availableYears.length - 1]) || 2026;
    const activeMonthStr = (!this.selectedMonth || this.selectedMonth === "all")
      ? (this.availableMonths?.[this.availableMonths.length - 1] || `${currentYear}-11`)
      : this.selectedMonth;
    const summaryFilter = this.heatmapViewMode === "github" ? String(currentYear) : activeMonthStr;
    const filteredScope = PulseAnalytics.filterState(this.masterState, summaryFilter, false);

    this.renderMonthSummaryStrip(filteredScope);
    if (this.heatmapViewMode === "github") {
      document.getElementById("github-heatmap-view")?.classList.remove("hidden");
      document.getElementById("month-calendar-cover-view")?.classList.add("hidden");
      if (yearSelector) yearSelector.classList.remove("hidden");
      document.getElementById("heatmap-display-title").textContent = `Listening Contribution Matrix (${currentYear})`;
      document.getElementById("heatmap-display-subtitle").textContent = "Hover squares for details or click any day to inspect full day records below";
      this.renderGitHubContributionMatrix();
    } else {
      document.getElementById("github-heatmap-view")?.classList.add("hidden");
      document.getElementById("month-calendar-cover-view")?.classList.remove("hidden");
      if (yearSelector) yearSelector.classList.add("hidden");

      const monthName = this.formatMonthName(activeMonthStr);
      document.getElementById("heatmap-display-title").textContent = `${monthName} Calendar (Cover Art View)`;
      document.getElementById("heatmap-display-subtitle").textContent = "Every day displays the album artwork of your #1 most played anthem";
      this.renderMonthCalendarCoverView(filteredScope);
    }
 }

 renderTimeNavigatorBar() {
    // Hierarchical month/year/decade navigation lives inside Cover Art Calendar header (#rhythm-cal-nav)
 }

 renderMonthSummaryStrip(filteredMonth) {
    const kpis = PulseAnalytics.computeHeroKPIs(filteredMonth);
    const artists = PulseAnalytics.computeArtistLeaderboard(filteredMonth, null);
    const songs = PulseAnalytics.computeSongsAndAlbums(filteredMonth);

    const hoursEl = document.getElementById("ms-summary-hours");
    const splitEl = document.getElementById("ms-summary-split");
    const songEl = document.getElementById("ms-summary-song");
    const artistEl = document.getElementById("ms-summary-artist");

    if (hoursEl) hoursEl.textContent = `${kpis.totalHoursFormatted} hrs`;
    if (splitEl) splitEl.textContent = `${kpis.dailyAverageHours}h/day • ${kpis.totalPlays} plays`;
    if (songEl) songEl.textContent = songs.topSongs[0]?.title || "—";
    if (artistEl) artistEl.textContent = artists.podium[0]?.name || "—";
 }

 /**
   * AUTHENTIC GITHUB CONTRIBUTION GRAPH with Dynamic Normalization & Glow Tiers
   */
 renderGitHubContributionMatrix() {
    const squaresGrid = document.getElementById("gh-squares-grid");
    const monthLabelsRow = document.getElementById("gh-month-labels");
    const tooltip = document.getElementById("gh-tooltip");
    const legendPeakLabel = document.getElementById("gh-legend-peak-label");
    if (!squaresGrid || !monthLabelsRow) return;

    const year = parseInt(this.heatmapYear || (this.availableYears?.[this.availableYears.length - 1]) || 2026, 10);
    const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
    const totalDays = isLeapYear ? 366 : 365;
    let maxActiveMs = 0;

    const yearPrefix = `${year}-`;
    const datesMap = {};
    const dayLedger = this.masterState.dayLedger || {};

    // 1. Seed from authoritative day ledger (strictly scoped to selected year)
    for (const [d, l] of Object.entries(dayLedger)) {
      if (!d.startsWith(yearPrefix)) continue;
      datesMap[d] = { ms: Number(l.ms) || 0, plays: Number(l.plays) || 0, topTrack: null, topMs: 0 };
      if (datesMap[d].ms > maxActiveMs) maxActiveMs = datesMap[d].ms;
    }

    // 2. Attach top track and fallback dates from tracks (strictly scoped to selected year)
    if (this.masterState.tracks) {
      this.masterState.tracks.forEach(t => {
        if (t.days) {
          for (const [d, val] of Object.entries(t.days)) {
            if (!d.startsWith(yearPrefix)) continue;
            if (!datesMap[d]) {
              datesMap[d] = { ms: val.ms || 0, plays: val.plays || 0, topTrack: t, topMs: 0 };
            }
            if ((val.ms || 0) > (datesMap[d].topMs || 0)) {
              datesMap[d].topMs = val.ms;
              datesMap[d].topTrack = t;
            }
            if (datesMap[d].ms > maxActiveMs) maxActiveMs = datesMap[d].ms;
          }
        }
      });
    }

    if (legendPeakLabel) {
      legendPeakLabel.textContent = `More (${(maxActiveMs / 3600000).toFixed(1)}h)`;
    }

    const monthColumns = new Map();
    const startDate = new Date(year, 0, 1);
    const startDayOfWeek = (startDate.getDay() + 6) % 7;

    let gridHtml = "";

    for (let i = 0; i < startDayOfWeek; i++) {
      gridHtml += `<div class="gh-cell" data-level="0" style="opacity:0.2;"></div>`;
    }

    let activeWeekColumn = 0;

    for (let dayOfYear = 0; dayOfYear < totalDays; dayOfYear++) {
      const curDate = new Date(year, 0, 1 + dayOfYear);
      const weekIndex = Math.floor((dayOfYear + startDayOfWeek) / 7);

      const m = curDate.getMonth();
      const dNum = curDate.getDate();
      if (dNum === 1 && !monthColumns.has(m)) {
        monthColumns.set(m, weekIndex);
      }

      const dateStr = `${year}-${String(m + 1).padStart(2, "0")}-${String(dNum).padStart(2, "0")}`;
      const dayData = datesMap[dateStr];
      const ms = dayData ? dayData.ms : 0;
      const plays = dayData ? dayData.plays : 0;
      const minutes = Math.round(ms / 60000);

      // Dynamic Min-Max Normalization into 5 Tiers
      const ratio = maxActiveMs > 0 ? ms / maxActiveMs : 0;
      let level = 0;
      if (ratio > 0.75) level = 4;
      else if (ratio > 0.50) level = 3;
      else if (ratio > 0.25) level = 2;
      else if (ratio > 0) level = 1;

      if (level > 0) activeWeekColumn = weekIndex;

      const isSelected = dateStr === this.selectedDayDate ? "selected" : "";
      gridHtml += `
        <div class="gh-cell ${isSelected}" 
             data-level="${level}" 
             data-date="${dateStr}"
             data-mins="${minutes}"
             data-plays="${plays}"
             data-top="${dayData?.topTrack?.title || ''}">
        </div>
      `;
    }

    const remainingDays = 7 - ((startDayOfWeek + totalDays) % 7);
    if (remainingDays < 7) {
      for (let i = 0; i < remainingDays; i++) {
        gridHtml += `<div class="gh-cell" data-level="0" style="opacity:0.2;"></div>`;
      }
    }

    squaresGrid.innerHTML = gridHtml;

    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let monthLabelsHtml = "";
    for (let col = 0; col < 53; col++) {
      let label = "";
      for (const [m, cIndex] of monthColumns.entries()) {
        if (cIndex === col) {
          label = monthNames[m];
          break;
        }
      }
      monthLabelsHtml += `<span>${label}</span>`;
    }
    monthLabelsRow.innerHTML = monthLabelsHtml;

    squaresGrid.querySelectorAll(".gh-cell[data-date]").forEach(cell => {
      cell.onmouseenter = e => {
        const date = cell.getAttribute("data-date");
        const mins = cell.getAttribute("data-mins");
        const plays = cell.getAttribute("data-plays");
        const top = cell.getAttribute("data-top");

        const formatted = this.formatDateLong(date);
        tooltip.innerHTML = `
          <strong>${formatted}</strong> • ${mins}m (${plays} plays)
          ${top ? `<div style="font-size:10.5px; color:rgba(255,255,255,0.6); margin-top:2px;">#1: ${top}</div>` : ""}
        `;
        tooltip.style.display = "block";
      };

      cell.onmousemove = e => {
        tooltip.style.left = `${e.clientX + 14}px`;
        tooltip.style.top = `${e.clientY - 28}px`;
      };

      cell.onmouseleave = () => {
        tooltip.style.display = "none";
      };

      cell.onclick = () => {
        squaresGrid.querySelectorAll(".gh-cell").forEach(c => c.classList.remove("selected"));
        cell.classList.add("selected");
        const dateStr = cell.getAttribute("data-date");
        this.selectCalendarDay(dateStr);
      };
    });

    const wrapper = document.getElementById("github-heatmap-view");
    if (wrapper && activeWeekColumn > 0) {
      setTimeout(() => {
        const targetScroll = Math.max(0, (activeWeekColumn - 8) * 17);
        wrapper.scrollTo({ left: targetScroll, behavior: "smooth" });
      }, 100);
    }

    if (this.selectedDayDate) {
      this.selectCalendarDay(this.selectedDayDate);
    }
 }

 renderMonthCalendarCoverView(filteredMonth) {
    const container = document.getElementById("cal-month-days-grid");
    const galleryContainer = document.getElementById("cal-month-anthem-gallery");
    const pickerGrid = document.getElementById("rhythm-cal-picker-grid");
    const subviewToggle = document.getElementById("cal-subview-toggle");
    const weekdayHeader = document.getElementById("cal-weekday-header-row");
    const calTitleBtn = document.getElementById("rhythm-cal-title");
    const calPrevBtn = document.getElementById("rhythm-cal-prev");
    const calNextBtn = document.getElementById("rhythm-cal-next");
    if (!container) return;

    if (!this.availableMonths || this.availableMonths.length === 0) {
      container.innerHTML = `<div style="padding:24px; color:var(--text-tertiary); text-align:center; grid-column:1/-1;">No monthly records found</div>`;
      if (galleryContainer) galleryContainer.innerHTML = `<div style="padding:24px; color:var(--text-tertiary); text-align:center;">No monthly records found</div>`;
      return;
    }

    let monthStr = this.selectedMonth;
    if (!monthStr || monthStr === "all") {
      monthStr = this.availableMonths[this.availableMonths.length - 1];
      this.selectedMonth = monthStr;
    }
    if (!monthStr || !monthStr.includes("-")) return;

    const [selYearNum, selMonthNum] = monthStr.split("-").map(Number);
    if (!this._rhythmCalLevel) this._rhythmCalLevel = "month";
    if (this._rhythmViewYear === undefined) this._rhythmViewYear = selYearNum;

    const activeMonthSet = new Set(this.availableMonths || []);
    const activeYearSet = new Set((this.availableMonths || []).map(x => x.slice(0, 4)));

    if (!this._rhythmCalNavBound) {
      this._rhythmCalNavBound = true;
      calTitleBtn?.addEventListener("click", () => {
        if (this._rhythmCalLevel === "month") {
          this._rhythmViewYear = parseInt((this.selectedMonth || "2026-11").split("-")[0], 10);
          this._rhythmCalLevel = "year";
        } else if (this._rhythmCalLevel === "year") {
          this._rhythmCalLevel = "decade";
        } else {
          this._rhythmCalLevel = "month";
        }
        this.renderMonthCalendarCoverView();
      });

      const stepRhythmNav = (delta) => {
        if (this._rhythmCalLevel === "decade") {
          this._rhythmViewYear = (this._rhythmViewYear ?? selYearNum) + delta * 12;
          this.renderMonthCalendarCoverView();
        } else if (this._rhythmCalLevel === "year") {
          this._rhythmViewYear = (this._rhythmViewYear ?? selYearNum) + delta;
          this.renderMonthCalendarCoverView();
        } else {
          const [cy, cm] = (this.selectedMonth || monthStr).split("-").map(Number);
          let ny = cy, nm = cm + delta;
          if (nm < 1) { nm = 12; ny -= 1; }
          else if (nm > 12) { nm = 1; ny += 1; }
          this.selectedMonth = `${ny}-${String(nm).padStart(2, "0")}`;
          this._rhythmViewYear = ny;
          this.renderTabTimeRhythm();
        }
      };
      calPrevBtn?.addEventListener("click", () => stepRhythmNav(-1));
      calNextBtn?.addEventListener("click", () => stepRhythmNav(1));
    }

    const isGalleryMode = subviewToggle?.querySelector(".view-toggle-btn.active")?.getAttribute("data-cal-subview") === "gallery";
    if (this._rhythmCalLevel === "decade") {
      const yr = this._rhythmViewYear ?? selYearNum;
      const startY = Math.floor(yr / 12) * 12;
      if (calTitleBtn) calTitleBtn.textContent = `${startY} – ${startY + 11}`;
      container.classList.add("hidden");
      weekdayHeader?.classList.add("hidden");
      galleryContainer?.classList.add("hidden");
      if (pickerGrid) {
        pickerGrid.classList.remove("hidden");
        let html = "";
        for (let y = startY; y < startY + 12; y++) {
          const isCur = y === selYearNum;
          const hasD = activeYearSet.has(String(y));
          html += `<button type="button" class="cal-tile ${isCur ? "active" : ""} ${hasD ? "has-data" : "no-data"}" data-ry-year="${y}">${y}</button>`;
        }
        pickerGrid.innerHTML = html;
        pickerGrid.querySelectorAll("[data-ry-year]").forEach(btn => {
          btn.onclick = () => {
            this._rhythmViewYear = parseInt(btn.getAttribute("data-ry-year"), 10);
            this._rhythmCalLevel = "year";
            this.renderMonthCalendarCoverView();
          };
        });
      }
      return;
    }

    if (this._rhythmCalLevel === "year") {
      const yr = this._rhythmViewYear ?? selYearNum;
      if (calTitleBtn) calTitleBtn.textContent = `${yr}`;
      container.classList.add("hidden");
      weekdayHeader?.classList.add("hidden");
      galleryContainer?.classList.add("hidden");
      if (pickerGrid) {
        pickerGrid.classList.remove("hidden");
        const mNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        pickerGrid.innerHTML = mNames.map((name, idx) => {
          const ym = `${yr}-${String(idx + 1).padStart(2, "0")}`;
          const isCur = ym === monthStr;
          const hasD = activeMonthSet.has(ym);
          return `<button type="button" class="cal-tile ${isCur ? "active" : ""} ${hasD ? "has-data" : "no-data"}" data-ry-month="${ym}">${name}</button>`;
        }).join("");
        pickerGrid.querySelectorAll("[data-ry-month]").forEach(btn => {
          btn.onclick = () => {
            this.selectedMonth = btn.getAttribute("data-ry-month");
            this._rhythmViewYear = yr;
            this._rhythmCalLevel = "month";
            this.renderTabTimeRhythm();
          };
        });
      }
      return;
    }

    pickerGrid?.classList.add("hidden");
    if (isGalleryMode) {
      container.classList.add("hidden");
      weekdayHeader?.classList.add("hidden");
      galleryContainer?.classList.remove("hidden");
    } else {
      container.classList.remove("hidden");
      weekdayHeader?.classList.remove("hidden");
      galleryContainer?.classList.add("hidden");
    }
    if (calTitleBtn) calTitleBtn.textContent = this.formatMonthName(monthStr);

    // Filter specifically for this month so month's dates and tracks are fully populated
    const monthState = (monthStr === this.selectedMonth && filteredMonth && filteredMonth.dates)
      ? filteredMonth
      : PulseAnalytics.filterState(this.masterState, monthStr, false);

    const [yearStr, mStr] = monthStr.split("-");
    const year = parseInt(yearStr, 10);
    const month = parseInt(mStr, 10) - 1;

    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const totalDaysInMonth = lastDay.getDate();
    const startDayOfWeek = (firstDay.getDay() + 6) % 7; // Mon=0, Sun=6

    let gridHtml = "";
    for (let i = 0; i < startDayOfWeek; i++) {
      gridHtml += `<div class="month-cover-cell empty-day"></div>`;
    }

    let galleryHtml = "";
    const activeDaysData = [];

    for (let day = 1; day <= totalDaysInMonth; day++) {
      const dateStr = `${yearStr}-${mStr.padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const dayData = monthState.dates ? monthState.dates[dateStr] : null;
      const isSelected = dateStr === this.selectedDayDate ? "selected" : "";

      if (dayData && dayData.ms > 0) {
        const sortedTracks = Array.isArray(dayData.tracks)
          ? [...dayData.tracks].sort((a, b) => (b.ms || 0) - (a.ms || 0))
          : [];
        const topTrack = sortedTracks.length > 0 ? sortedTracks[0] : null;
        const mins = Math.round(dayData.ms / 60000);
        const topTitle = topTrack && topTrack.title ? ` • #1: ${topTrack.title}` : "";
        const artUrl = topTrack ? artEngine.getTrackArtworkUrl(topTrack, this.masterState.artMap) : "";

        activeDaysData.push({ dateStr, day, dayData, topTrack, mins, artUrl });

        gridHtml += `
          <div class="month-cover-cell ${isSelected}" data-date="${dateStr}" title="${dateStr}: ${mins}m (${dayData.plays || 0} plays)${topTitle}">
            ${artUrl ? `<img class="month-cell-bg-art" ${this.artImgAttrs(topTrack?.id)} src="${artUrl}" alt="" />` : `<div class="month-cell-bg-art" style="background:rgba(250,36,60,0.18);"></div>`}
            <span class="month-cell-day-num">${day}</span>
            <span class="month-cell-min-badge">${mins}m</span>
          </div>
        `;
      } else {
        gridHtml += `
          <div class="month-cover-cell ${isSelected}" data-date="${dateStr}" title="${dateStr}: 0 mins">
            <span class="month-cell-day-num" style="background:transparent; color:rgba(255,255,255,0.4);">${day}</span>
          </div>
        `;
      }
    }

    // Sort active days descending (newest first) for the Daily Anthem Gallery
    activeDaysData.sort((a, b) => b.day - a.day);
    if (activeDaysData.length > 0) {
      activeDaysData.forEach(item => {
        const isSelected = item.dateStr === this.selectedDayDate ? "selected" : "";
        const dateObj = new Date(year, month, item.day);
        const dateFormatted = dateObj.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
        const fallbackArt = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200";

        galleryHtml += `
          <div class="anthem-day-card ${isSelected}" data-date="${item.dateStr}">
            <img class="anthem-day-art" ${this.artImgAttrs(item.topTrack?.id)} src="${item.artUrl || artEngine.fallbackSvgUri}" alt="" />
            <div class="anthem-day-info">
              <span class="anthem-day-date-tag">${dateFormatted}</span>
              <div class="anthem-day-title">${item.topTrack ? item.topTrack.title : "Playback Session"}</div>
              <div class="anthem-day-artist">${item.topTrack ? item.topTrack.artist : "Multiple Artists"}</div>
              <div class="anthem-day-stats">${item.mins} mins tracked • ${item.dayData.plays || 1} plays</div>
            </div>
          </div>
        `;
      });
    } else {
      galleryHtml = `<div style="text-align:center; padding:24px; color:var(--text-tertiary); grid-column:1/-1;">No listening sessions recorded for this month.</div>`;
    }

    container.innerHTML = gridHtml;
    if (galleryContainer) galleryContainer.innerHTML = galleryHtml;

    // Subview mode switcher (Calendar Grid vs Anthem Gallery)
    if (subviewToggle && !this._calSubviewBound) {
      this._calSubviewBound = true;
      subviewToggle.querySelectorAll(".view-toggle-btn").forEach(btn => {
        btn.onclick = () => {
          subviewToggle.querySelectorAll(".view-toggle-btn").forEach(b => b.classList.remove("active"));
          btn.classList.add("active");
          this._rhythmCalLevel = "month";
          pickerGrid?.classList.add("hidden");
          const curMonth = (!this.selectedMonth || this.selectedMonth === "all")
            ? (this.availableMonths?.[this.availableMonths.length - 1] || "2026-11")
            : this.selectedMonth;
          if (calTitleBtn) calTitleBtn.textContent = this.formatMonthName(curMonth);
          const mode = btn.getAttribute("data-cal-subview");
          if (mode === "gallery") {
            container.classList.add("hidden");
            if (weekdayHeader) weekdayHeader.classList.add("hidden");
            if (galleryContainer) galleryContainer.classList.remove("hidden");
          } else {
            container.classList.remove("hidden");
            if (weekdayHeader) weekdayHeader.classList.remove("hidden");
            if (galleryContainer) galleryContainer.classList.add("hidden");
          }
        };
      });
    }

    // Attach click events to both grid cells and gallery cards
    const handleDayClick = (dateStr) => {
      document.querySelectorAll(".month-cover-cell, .anthem-day-card").forEach(c => {
        c.classList.toggle("selected", c.getAttribute("data-date") === dateStr);
      });
      this.selectCalendarDay(dateStr);
    };

    container.querySelectorAll(".month-cover-cell[data-date]").forEach(cell => {
      cell.onclick = () => handleDayClick(cell.getAttribute("data-date"));
    });

    if (galleryContainer) {
      galleryContainer.querySelectorAll(".anthem-day-card[data-date]").forEach(card => {
        card.onclick = () => handleDayClick(card.getAttribute("data-date"));
      });
    }

    if (this.selectedDayDate && this.selectedDayDate.startsWith(monthStr)) {
      this.selectCalendarDay(this.selectedDayDate);
    } else if (activeDaysData.length > 0) {
      // Default to latest active day in the month
      this.selectCalendarDay(activeDaysData[0].dateStr);
    }
 }

 selectCalendarDay(dateStr) {
    this.selectedDayDate = dateStr;
    const dayIdx = this.availableDays ? this.availableDays.indexOf(dateStr) : -1;
    if (dayIdx !== -1) {
      const maxStart = Math.max(0, this.availableDays.length - 5);
      this.dailyWindowStart = Math.min(maxStart, Math.max(0, Math.floor(dayIdx / 5) * 5));
    }

    const dateTitle = document.getElementById("inspector-selected-date");
    const statsEl = document.getElementById("inspector-selected-stats");
    const listEl = document.getElementById("inspector-selected-tracks");
    const jumpBtn = document.getElementById("btn-jump-to-daily-mode");

    const spotlightCard = document.getElementById("inspector-spotlight-card");
    const spotlightArt = document.getElementById("inspector-spotlight-art");
    const spotlightTitle = document.getElementById("inspector-spotlight-title");
    const spotlightArtist = document.getElementById("inspector-spotlight-artist");
    const spotlightStats = document.getElementById("inspector-spotlight-stats");

    if (!dateStr) return;

    // Highlight selected elements across views
    document.querySelectorAll(".month-cover-cell, .anthem-day-card").forEach(el => {
      el.classList.toggle("selected", el.getAttribute("data-date") === dateStr);
    });

    const dayData = PulseAnalytics.computeDayBreakdown(this.masterState, dateStr);
    if (!dayData) return;

    if (dateTitle) dateTitle.textContent = this.formatDateLong(dateStr);
    if (statsEl) statsEl.textContent = `${dayData.formattedTime} • ${dayData.totalPlays} plays`;

    // Render Hero Spotlight Card with large artwork
    if (spotlightCard && dayData.tracks && dayData.tracks.length > 0) {
      const topSong = dayData.tracks[0];
      const art = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap);
      if (spotlightArt) spotlightArt.src = art || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200";
      if (spotlightTitle) spotlightTitle.textContent = topSong.title;
      if (spotlightArtist) spotlightArtist.textContent = topSong.artist;
      if (spotlightStats) spotlightStats.textContent = `${topSong.totalMinutes} mins tracked • ${topSong.plays || 1} plays on this day`;
      spotlightCard.classList.remove("hidden");
      spotlightCard.onclick = () => this.openSongDeepDive(topSong);
    } else if (spotlightCard) {
      spotlightCard.classList.add("hidden");
    }

    // Render mini hourly curve in inspector
    this.renderInspectorMiniHourly(dayData);

    if (jumpBtn) {
      jumpBtn.onclick = () => {
        this.selectedDayDate = dateStr;
        this.switchAppTab("listen-now");
        this.setListenNowMode("daily");
      };
    }

    if (listEl) {
      if (dayData.tracks.length === 0) {
        listEl.innerHTML = `
          <div style="font-size:13px; color:var(--text-tertiary); text-align:center; padding:20px; grid-column:1/-1;">
            ${dayData.totalMs > 0 ? `Device playback session logged: ${dayData.formattedTime} (${dayData.totalPlays} plays)` : `No listening recorded on this date.`}
          </div>
        `;
        return;
      }

      listEl.innerHTML = dayData.tracks.map(t => {
        const artUrl = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
        return `
          <div class="inspector-mini-track" data-track-id="${t.id}">
            <img class="inspector-mini-art" src="${artUrl}" alt="" />
            <div class="inspector-mini-info">
              <div class="inspector-mini-title">${t.title}</div>
              <div class="inspector-mini-artist">${t.artist}</div>
            </div>
            <span class="inspector-mini-time">${t.totalMinutes}m</span>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll(".inspector-mini-track").forEach(item => {
        item.onclick = () => {
          const id = item.getAttribute("data-track-id");
          const track = dayData.tracks.find(x => x.id === id);
          if (track) this.openSongDeepDive(track);
        };
      });
    }
 }

 renderInspectorMiniHourly(dayData) {
    const canvas = document.getElementById("chart-inspector-hourly");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.inspectorHourly) this.charts.inspectorHourly.destroy();

    const pal = this.getThemePalette();
    const labels = Array.from({ length: 24 }, (_, i) => formatHour12(i));
    const dataValues = dayData.projectedHourlyHours;

    this.charts.inspectorHourly = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: pal.isMulti
              ? dataValues.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : `rgba(${pal.accentRgb}, 0.75)`,
            hoverBackgroundColor: pal.accentRose,
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              title: items => `${items[0].label}`,
              label: ctx => ` ${ctx.parsed.y} hrs`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 9 }, maxTicksLimit: 8 }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 9 }, callback: v => `${v}h` }
          }
        }
      }
    });
 }

 renderCircadianChart(hourlyData) {
    const canvas = document.getElementById("chart-circadian-curve");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.circadian) this.charts.circadian.destroy();

    const pal = this.getThemePalette();
    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 200);
    gradient.addColorStop(0, `rgba(${pal.accentRgb}, 0.35)`);
    gradient.addColorStop(1, `rgba(${pal.accentRgb}, 0.0)`);

    let strokeStyle = pal.accent;
    if (pal.isMulti) {
      const mLine = ctx.createLinearGradient(0, 0, canvas.width || 600, 0);
      mLine.addColorStop(0, "#6366F1");
      mLine.addColorStop(0.35, "#06B6D4");
      mLine.addColorStop(0.7, "#F59E0B");
      mLine.addColorStop(1, "#FA243C");
      strokeStyle = mLine;
    }

    const labels = Array.from({ length: 24 }, (_, i) => formatHour12(i));

    this.charts.circadian = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            data: hourlyData.hourlyPlays,
            borderColor: strokeStyle,
            backgroundColor: gradient,
            borderWidth: 2,
            tension: 0.4,
            fill: true,
            pointRadius: 0,
            pointHoverRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            callbacks: {
              label: ctx => ` ${formatNumber(ctx.parsed.y)} plays`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 }, maxTicksLimit: 9 }
          },
          y: {
            beginAtZero: true,
            grid: { color: pal.gridColor },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 }, callback: v => `${formatNumber(v)} plays` }
          }
        }
      }
    });
 }

 renderWeeklyBarsChart(weeklyData) {
    const canvas = document.getElementById("chart-weekly-bars");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.weeklyBars) this.charts.weeklyBars.destroy();

    const pal = this.getThemePalette();
    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 220);
    grad.addColorStop(0, `rgba(${pal.accentRgb}, 0.95)`);
    grad.addColorStop(1, `rgba(${pal.accentRgb}, 0.25)`);

    this.charts.weeklyBars = new Chart(canvas, {
      type: "bar",
      data: {
        labels: weeklyData.daysOfWeek,
        datasets: [
          {
            data: weeklyData.radarAveragesHours,
            backgroundColor: pal.isMulti
              ? weeklyData.daysOfWeek.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : grad,
            hoverBackgroundColor: pal.accentRose,
            borderRadius: 10,
            borderSkipped: false,
            maxBarThickness: 28
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            callbacks: {
              label: ctx => ` ${ctx.parsed.y} hrs average`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.labelColor, font: { family: "Inter", size: 11, weight: "600" } }
          },
          y: {
            beginAtZero: true,
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter", size: 10 },
              callback: v => `${v}h`
            }
          }
        }
      }
    });
 }

 renderMonthlyHorizonChart(monthlyYearly) {
    const canvas = document.getElementById("chart-monthly-horizon");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.monthlyHorizon) this.charts.monthlyHorizon.destroy();

    const pal = this.getThemePalette();
    const isSingleYear = this.masterTimeMode === "yearly";
    const labels = monthlyYearly.monthsSummary.map(m => formatMonthLabel(m.month, "short", isSingleYear));
    const rawMonths = monthlyYearly.monthsSummary.map(m => m.month);
    const dataValues = monthlyYearly.monthsSummary.map(m =>
      this.monthMetric === "hours" ? parseFloat(m.totalHours) : m.plays
    );

    const ctx = canvas.getContext("2d");
    const mGrad = ctx.createLinearGradient(0, 0, 0, 260);
    mGrad.addColorStop(0, `rgba(${pal.accentRgb}, 0.95)`);
    mGrad.addColorStop(1, `rgba(${pal.accentRgb}, 0.22)`);

    this.charts.monthlyHorizon = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: pal.isMulti
              ? dataValues.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : mGrad,
            hoverBackgroundColor: pal.accentRose,
            borderRadius: 10,
            borderSkipped: false,
            maxBarThickness: 36
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            callbacks: {
              title: items => {
                const idx = items[0]?.dataIndex ?? 0;
                return formatMonthLabel(rawMonths[idx], "full", false);
              },
              label: ctx =>
                this.monthMetric === "hours"
                  ? ` ${ctx.parsed.y} hrs listened`
                  : ` ${formatNumber(ctx.parsed.y)} completed plays`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter" } }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { family: "Inter" },
              callback: v => (this.monthMetric === "hours" ? `${v}h` : v)
            }
          }
        }
      }
    });
 }

 /**
   * =========================================================================
   * TAB 3: Artists (Podium, Constellation Canvas & Gallery)
   * =========================================================================
   */
 async renderTabArtists(filtered) {
    const data = PulseAnalytics.computeArtistLeaderboard(filtered, null);

    // 1. Interactive Artist Gravity Constellation vs Mobile Collaborations Switcher
    const constToggle = document.getElementById("constellation-view-toggle");
    const canvasWrap = document.getElementById("constellation-canvas-wrap");
    const collabsView = document.getElementById("constellation-collabs-view");

    // Default to Creative Duos Split Studio on all screen sizes
    if (this._userConstellationMode === undefined) {
      this._userConstellationMode = "collabs";
    }

    const hoverBanner = document.getElementById("constellation-hover-banner");
    const applyConstellationMode = (mode) => {
      this._userConstellationMode = mode;
      if (constToggle) {
        constToggle.querySelectorAll(".view-toggle-btn").forEach(btn => {
          btn.classList.toggle("active", btn.getAttribute("data-constellation-view") === mode);
        });
      }
      if (mode === "collabs") {
        if (canvasWrap) canvasWrap.classList.add("hidden");
        if (hoverBanner) hoverBanner.classList.add("hidden");
        if (collabsView) collabsView.classList.remove("hidden");
      } else {
        if (canvasWrap) canvasWrap.classList.remove("hidden");
        if (hoverBanner) hoverBanner.classList.remove("hidden");
        if (collabsView) collabsView.classList.add("hidden");
        this.renderArtistConstellation(data.leaderboard, filtered);
      }
    };

    if (constToggle && !this._constToggleBound) {
      this._constToggleBound = true;
      constToggle.querySelectorAll(".view-toggle-btn").forEach(btn => {
        btn.onclick = () => {
          applyConstellationMode(btn.getAttribute("data-constellation-view"));
        };
      });
    }

    applyConstellationMode(this._userConstellationMode);
    this.renderConstellationCollabsView(data.leaderboard, filtered);
    this.renderArtistOrigins(filtered);

    // 2. Top 3 Podium Cards
    const podiumEl = document.getElementById("artists-podium-cards");
    if (podiumEl) {
      podiumEl.innerHTML = data.podium.map((a, idx) => {
        const topTrackTitle = a.topTracks[0]?.title || "Top Anthem";
        return `
          <div class="glass-card podium-glass-card" data-artist-index="${idx}">
            <img class="podium-portrait" ${this.artistImgAttrs(a.name)} src="${artEngine.fallbackSvgUri}" alt="${a.name}" />
            <div class="podium-info">
              <span class="podium-rank-tag">#${idx + 1} ARTIST</span>
              <div class="podium-name">${a.name}</div>
              <div class="podium-metric">${this.isPlaysRanked() ? `${formatNumber(a.plays)} plays • ${a.hours} hrs` : `${a.hours} hrs • ${formatNumber(a.plays)} plays`}</div>
              <span class="podium-top-chip" title="${topTrackTitle}">▶ ${topTrackTitle}</span>
            </div>
          </div>
        `;
      }).join("");

      data.podium.forEach(a => {
        artEngine.getArtistPortrait(a.name, this.masterState.searchHistory, this.masterState.portraitMap, a.topTracks)
          .then(portrait => {
            const img = podiumEl.querySelector(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`);
            if (img && portrait) img.src = portrait;
          });
      });

      podiumEl.querySelectorAll(".podium-glass-card").forEach((card, idx) => {
        card.onclick = () => this.openArtistDrawer(data.podium[idx]);
      });
    }

    // 3. All Artists Gallery (Capped at 210px) with Rank Badges
    const galleryEl = document.getElementById("all-artists-gallery");
    if (galleryEl) {
      galleryEl.innerHTML = data.leaderboard.slice(0, 48).map((a, idx) => `
        <div class="artist-gallery-card" data-artist-idx="${idx}">
          <div class="artist-gallery-art-wrap">
            <img class="artist-squircle-portrait" ${this.artistImgAttrs(a.name)} src="${artEngine.fallbackSvgUri}" alt="${a.name}" />
            <span class="artist-gallery-rank-badge">#${idx + 1}</span>
          </div>
          <div class="artist-gallery-name">${a.name}</div>
          <div class="artist-gallery-sub">${a.hours} hrs • ${a.plays} plays</div>
        </div>
      `).join("");

      data.leaderboard.slice(0, 48).forEach(a => {
        artEngine.getArtistPortrait(a.name, this.masterState.searchHistory, this.masterState.portraitMap, a.topTracks)
          .then(portrait => {
            const img = galleryEl.querySelector(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`);
            if (img && portrait) img.src = portrait;
          });
      });

      galleryEl.querySelectorAll(".artist-gallery-card").forEach(card => {
        const idx = parseInt(card.getAttribute("data-artist-idx"), 10);
        card.onclick = () => this.openArtistDrawer(data.leaderboard[idx]);
      });
    }
 }

 renderConstellationCollabsView(artistsList, filteredState) {
    const duoListEl = document.getElementById("collab-duo-list");
    const discogEl = document.getElementById("collab-discog-panel");
    if (!duoListEl || !discogEl) return;

    const topArtists = (artistsList || []).slice(0, 14);
    if (topArtists.length === 0) {
      duoListEl.innerHTML = `<div style="padding:20px; color:var(--text-tertiary);">No artists found</div>`;
      discogEl.innerHTML = "";
      return;
    }

    const allTracks = (filteredState?.tracks?.length > 0) ? filteredState.tracks : (this.masterState?.tracks || []);
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trackMatchesArtist = (t, artistName) => {
      const norm = artistName.toLowerCase().trim();
      if (t.artists && t.artists.some(a => a.toLowerCase().trim() === norm)) return true;
      if (t.primaryArtist && t.primaryArtist.toLowerCase().trim() === norm) return true;
      if (norm === "a.r. rahman") {
        if (t.artists && t.artists.some(a => a.toLowerCase().includes("rahman"))) return true;
        if (t.artist && t.artist.toLowerCase().includes("rahman")) return true;
      }
      const regex = new RegExp("(^|[^a-zA-Z0-9])" + escapeRegex(artistName) + "($|[^a-zA-Z0-9])", "i");
      return regex.test(t.artist || "") || regex.test(t.title || "");
    };

    const getInitials = (name) => String(name || "A").split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase();
    const monogramSvg = (name) => {
      const init = getInitials(name);
      return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#27272a"/><stop offset="100%" stop-color="#18181b"/></linearGradient></defs><rect width="80" height="80" rx="40" fill="url(#g)"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#e4e4e7" font-family="Inter,sans-serif" font-size="28" font-weight="700">${init}</text></svg>`)}`;
    };

    const collabs = [];
    for (let i = 0; i < topArtists.length; i++) {
      for (let j = i + 1; j < topArtists.length; j++) {
        const artistA = topArtists[i];
        const artistB = topArtists[j];
        const sharedTracks = allTracks.filter(t => trackMatchesArtist(t, artistA.name) && trackMatchesArtist(t, artistB.name));
        if (sharedTracks.length > 0) {
          const totalMs = sharedTracks.reduce((sum, t) => sum + (t.ms || 0), 0);
          collabs.push({
            id: `${i}-${j}`,
            artistA,
            artistB,
            count: sharedTracks.length,
            totalHours: (totalMs / 3600000).toFixed(1),
            tracks: [...sharedTracks].sort((a, b) => (b.ms || 0) - (a.ms || 0))
          });
        }
      }
    }
    collabs.sort((a, b) => b.count - a.count || parseFloat(b.totalHours) - parseFloat(a.totalHours));

    if (collabs.length === 0) {
      duoListEl.innerHTML = `<div style="padding:20px; color:var(--text-tertiary);">No multi-artist collaborations recorded in this timeframe.</div>`;
      discogEl.innerHTML = "";
      return;
    }

    const maxCount = Math.max(1, collabs[0].count);
    let activeIdx = 0;

    const renderDiscog = (idx) => {
      const c = collabs[idx];
      if (!c) return;
      const monoA = monogramSvg(c.artistA.name);
      const monoB = monogramSvg(c.artistB.name);

      discogEl.innerHTML = `
        <div class="collab-discog-header">
          <div class="duo-avatars">
            <img class="duo-avatar" data-artist-portrait="${encodeURIComponent(c.artistA.name)}" src="${monoA}" alt="${c.artistA.name}" />
            <img class="duo-avatar" data-artist-portrait="${encodeURIComponent(c.artistB.name)}" src="${monoB}" alt="${c.artistB.name}" />
          </div>
          <div style="min-width:0; flex:1;">
            <div style="font-size:16px; font-weight:700; color:#fff;">${c.artistA.name} × ${c.artistB.name}</div>
            <div style="font-size:12px; color:rgba(255,255,255,0.58); margin-top:2px;">${pluralize(c.count, "shared track")} · ${c.totalHours}h total listening</div>
          </div>
        </div>
        <div class="collab-tracks-list">
          ${c.tracks.map((t, ti) => {
            const artUrl = artEngine.getTrackArtworkUrl(t, this.masterState?.artMap, null, { size: "thumb" }) || artEngine.fallbackSvgUri;
            const hrs = ((t.ms || 0) / 3600000).toFixed(1);
            return `
              <div class="collab-track-row">
                <img class="collab-track-art" src="${artUrl}" alt="${t.title}" loading="lazy" />
                <div class="collab-track-info">
                  <div class="collab-track-title" title="${t.title}">${t.title}</div>
                  <div class="collab-track-sub">${pluralize(t.plays || 0, "play")} · ${hrs}h</div>
                </div>
                <button class="collab-play-btn" data-collab-play="${ti}" title="Play 30s preview" aria-label="Play ${t.title}">${icon("play", 12)}</button>
              </div>
            `;
          }).join("")}
        </div>
      `;

      discogEl.querySelectorAll("[data-collab-play]").forEach(btn => {
        btn.onclick = () => {
          const track = c.tracks[parseInt(btn.getAttribute("data-collab-play"), 10)];
          if (track) pulsePlayer.playTrackPreview(track, this.masterState?.artMap);
        };
      });

      [c.artistA, c.artistB].forEach(a => {
        artEngine.getArtistPortrait(a.name, this.masterState?.searchHistory, this.masterState?.portraitMap, a.topTracks)
          .then(url => {
            if (!url) return;
            discogEl.querySelectorAll(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`).forEach(img => { img.src = url; });
          });
      });
    };

    duoListEl.innerHTML = collabs.slice(0, 18).map((c, idx) => {
      const monoA = monogramSvg(c.artistA.name);
      const monoB = monogramSvg(c.artistB.name);
      const pct = Math.round((c.count / maxCount) * 100);
      return `
        <div class="collab-duo-row ${idx === 0 ? "active" : ""}" data-duo-idx="${idx}">
          <div class="duo-avatars">
            <img class="duo-avatar" data-artist-portrait="${encodeURIComponent(c.artistA.name)}" src="${monoA}" alt="${c.artistA.name}" />
            <img class="duo-avatar" data-artist-portrait="${encodeURIComponent(c.artistB.name)}" src="${monoB}" alt="${c.artistB.name}" />
          </div>
          <div class="duo-meta">
            <div class="duo-title" title="${c.artistA.name} × ${c.artistB.name}">${c.artistA.name} × ${c.artistB.name}</div>
            <div class="duo-strength-bar"><span style="width:${pct}%"></span></div>
          </div>
          <div class="duo-stat">${c.count} · ${c.totalHours}h</div>
        </div>
      `;
    }).join("");

    duoListEl.querySelectorAll(".collab-duo-row").forEach(row => {
      row.onclick = () => {
        duoListEl.querySelectorAll(".collab-duo-row").forEach(r => r.classList.remove("active"));
        row.classList.add("active");
        activeIdx = parseInt(row.getAttribute("data-duo-idx"), 10);
        renderDiscog(activeIdx);
      };
    });

    topArtists.forEach(a => {
      artEngine.getArtistPortrait(a.name, this.masterState?.searchHistory, this.masterState?.portraitMap, a.topTracks)
        .then(url => {
          if (!url) return;
          duoListEl.querySelectorAll(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`).forEach(img => { img.src = url; });
        });
    });

    renderDiscog(0);
  }

  async renderArtistOrigins(filtered) {
    const canvas = document.getElementById("artists-world-map-canvas");
    const listEl = document.getElementById("artists-country-breakdown-list");
    const spotlightEl = document.getElementById("artists-country-spotlight");
    const tooltipEl = document.getElementById("world-map-tooltip");
    const regionPills = document.getElementById("atlas-region-pills");
    if (!canvas) return;

    const origins = PulseAnalytics.computeArtistOrigins(filtered);
    const countries = origins.countries || [];
    const geoCountries = countries.filter(c => c.country !== "International");
    const intlEntry = countries.find(c => c.country === "International");

    const intlCaption = intlEntry ? ` · ${pluralize(intlEntry.artistCount, "unclassified artist", "unclassified artists")}` : "";
    const originsCardSub = document.querySelector("#artists-world-origins-card .section-card-sub");
    if (originsCardSub) {
      if (geoCountries.length === 0) {
        originsCardSub.textContent = "No geographic origin data for this timeframe";
      } else if (geoCountries.length === 1) {
        originsCardSub.textContent = `Your sound came from ${geoCountries[0].country} (100%)${intlCaption}`;
      } else {
        originsCardSub.textContent = `Your sound spans ${pluralize(geoCountries.length, "country", "countries")} — led by ${geoCountries[0].country} (${geoCountries[0].percent}%)${intlCaption}`;
      }
    }
    if (tooltipEl) tooltipEl.classList.add("hidden");

    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(300, rect.width || 560);
    const H = Math.max(240, rect.height || 340);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    if (!this._worldAtlasGeo && typeof d3 !== "undefined" && typeof topojson !== "undefined") {
      try {
        const res = await fetch("./assets/world-110m.json");
        const atlas = await res.json();
        const geo = topojson.feature(atlas, atlas.objects.countries);
        geo.features = geo.features.filter(f => String(f.id) !== "010");
        this._worldAtlasGeo = geo;
      } catch (e) {
        console.warn("World atlas load failed:", e);
      }
    }

    const pal = this.getThemePalette();
    const usePlays = this.isPlaysRanked();
    const isoMap = new Map();
    const maxGeoMetric = Math.max(1, ...geoCountries.map(c => usePlays ? (c.plays || 0) : (c.hours || 0)));
    const lerp = (a, b, t) => Math.round(a + (b - a) * t);
    const { r: ar, g: ag, b: ab } = (() => {
      const clean = (pal.accent || "#FA243C").replace("#", "");
      const num = parseInt(clean.length === 3 ? clean.split("").map(x => x + x).join("") : clean, 16);
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    })();
    const shadeAccent = (ratio) => {
      const t = Math.pow(Math.max(0, Math.min(1, ratio)), 0.62);
      const baseR = pal.isLight ? 148 : 38;
      const baseG = pal.isLight ? 163 : 18;
      const baseB = pal.isLight ? 184 : 42;
      const r = lerp(baseR, ar, t);
      const g = lerp(baseG, ag, t);
      const b = lerp(baseB, ab, t);
      const hex = `#${[r, g, b].map(v => v.toString(16).padStart(2, "0")).join("")}`;
      const r2 = lerp(r, 255, 0.25);
      const g2 = lerp(g, 255, 0.25);
      const b2 = lerp(b, 255, 0.25);
      const hex2 = `#${[r2, g2, b2].map(v => v.toString(16).padStart(2, "0")).join("")}`;
      return { color: hex, gradient: [hex, hex2] };
    };
    geoCountries.forEach((c, ci) => {
      if (pal.isMulti) {
        const mc = pal.multiPalette[ci % pal.multiPalette.length];
        c._monoColor = mc;
        c._monoGrad = [mc, mc];
      } else {
        const s = shadeAccent((usePlays ? (c.plays || 0) : (c.hours || 0)) / maxGeoMetric);
        c._monoColor = s.color;
        c._monoGrad = s.gradient;
      }
      if (c.iso) isoMap.set(String(c.iso), c);
    });
    const useD3 = Boolean(this._worldAtlasGeo && typeof d3 !== "undefined");

    const REGION_BOXES = {
      world: null,
      asia: { type: "Feature", geometry: { type: "MultiPoint", coordinates: [[58, 5], [150, 52]] } },
      americas: { type: "Feature", geometry: { type: "MultiPoint", coordinates: [[-142, 12], [-50, 62]] } },
      europe: { type: "Feature", geometry: { type: "MultiPoint", coordinates: [[-12, 36], [36, 62]] } }
    };

    if (!this._atlasRegion) this._atlasRegion = "world";
    let activeSelected = null;
    let activeHover = null;

    const getProjection = () => {
      if (!useD3) return null;
      const box = REGION_BOXES[this._atlasRegion];
      return box
        ? d3.geoNaturalEarth1().fitExtent([[18, 18], [W - 18, H - 18]], box)
        : d3.geoNaturalEarth1().fitExtent([[10, 12], [W - 10, H - 12]], this._worldAtlasGeo);
    };

    const hexToRgba = (hex, a) => {
      const clean = (hex || "#F43F5E").replace("#", "");
      const num = parseInt(clean.length === 3 ? clean.split("").map(x => x + x).join("") : clean, 16);
      const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
      return `rgba(${r},${g},${b},${a})`;
    };

    if (this._originsAnimId) {
      cancelAnimationFrame(this._originsAnimId);
      this._originsAnimId = null;
    }

    const drawMap = (focusCountry = null, phase = 0) => {
      ctx.clearRect(0, 0, W, H);
      const ocean = ctx.createRadialGradient(W * 0.5, H * 0.45, 30, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
      ocean.addColorStop(0, pal.mapOcean0);
      ocean.addColorStop(1, pal.mapOcean1);
      ctx.fillStyle = ocean;
      ctx.fillRect(0, 0, W, H);

      const projection = getProjection();
      const geoPath = useD3 && projection ? d3.geoPath(projection, ctx) : null;
      const centroidMap = new Map();

      if (useD3 && geoPath) {
        this._worldAtlasGeo.features.forEach(feat => {
          const match = isoMap.get(String(feat.id).padStart(3, "0"));
          ctx.beginPath();
          geoPath(feat);
          if (match) {
            const col = match._monoColor || pal.accent;
            const isDim = focusCountry && focusCountry !== match;
            ctx.fillStyle = isDim ? hexToRgba(col, 0.22) : (focusCountry === match ? pal.accentRose : hexToRgba(col, 0.88));
            ctx.fill();
            ctx.strokeStyle = isDim ? hexToRgba(col, 0.30) : (focusCountry === match ? (pal.isLight ? "#0F172A" : "#FFFFFF") : hexToRgba(match._monoGrad?.[1] || col, 0.85));
            ctx.lineWidth = focusCountry === match ? 1.5 : 0.85;
            ctx.stroke();

            const cent = geoPath.centroid(feat);
            if (cent && !isNaN(cent[0]) && !isNaN(cent[1])) {
              centroidMap.set(match.country, { x: cent[0], y: cent[1] });
            }
          } else {
            ctx.fillStyle = pal.mapLand;
            ctx.fill();
            ctx.strokeStyle = pal.mapLandBorder;
            ctx.lineWidth = 0.65;
            ctx.stroke();
          }
        });
      }

      const maxMetric = Math.max(1, ...geoCountries.map(c => usePlays ? (c.plays || 0) : (c.hours || 0)));
      const placedBoxes = [];
      const collidesBox = (bx, by, bw, bh) => placedBoxes.some(b =>
        !(bx + bw < b.x || bx > b.x + b.w || by + bh < b.y || by > b.y + b.h)
      );

      geoCountries.forEach((c, idx) => {
        const p = centroidMap.get(c.country) || (projection
          ? (() => { const pt = projection([c.lon, c.lat]); return pt ? { x: pt[0], y: pt[1] } : { x: W / 2, y: H / 2 }; })()
          : { x: ((c.lon + 180) / 360) * W, y: ((90 - c.lat) / 180) * H });
        const metricVal = usePlays ? (c.plays || 0) : (c.hours || 0);
        const shareScale = 0.65 + (metricVal / maxMetric) * 0.85;
        c._px = p.x; c._py = p.y; c._pr = 26 * shareScale;

        const isDim = focusCountry && focusCountry !== c;
        const mCol = c._monoColor || pal.accent;
        if (!isDim) {
          for (let ring = 0; ring < 3; ring++) {
            const prog = ((phase * 0.32 + ring * 0.33 + idx * 0.14) % 1);
            const rad = (10 + prog * 40) * shareScale;
            const alpha = (1 - prog) * (focusCountry === c ? 0.44 : 0.24);
            ctx.beginPath();
            ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
            ctx.strokeStyle = hexToRgba(mCol, alpha);
            ctx.lineWidth = focusCountry === c ? 1.8 : 1.15;
            ctx.stroke();
          }
        }

        // Only render clean callout pills for Top 3 non-colliding countries (or focused country)
        const shouldTryLabel = focusCountry === c || (idx < 3 && this._atlasRegion === "world") || this._atlasRegion !== "world";
        if (shouldTryLabel && p.x > 16 && p.x < W - 16 && p.y > 16 && p.y < H - 16) {
          const lx = Math.min(W - 92, Math.max(12, p.x + 12));
          const ly = Math.min(H - 36, Math.max(16, p.y - 24));
          const lw = Math.max(66, c.country.length * 7.2 + 18);
          const lh = 22;
          if (focusCountry === c || !collidesBox(lx - 4, ly - 4, lw + 8, lh + 8)) {
            placedBoxes.push({ x: lx, y: ly, w: lw, h: lh });
            ctx.save();
            ctx.fillStyle = pal.isLight ? "rgba(255, 255, 255, 0.92)" : "rgba(6, 7, 12, 0.88)";
            ctx.strokeStyle = hexToRgba(mCol, 0.65);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(lx, ly, lw, lh, 999);
            ctx.fill();
            ctx.stroke();
            ctx.font = "600 10.5px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
            ctx.fillStyle = pal.isLight ? "#0F172A" : "#FFFFFF";
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(c.country, lx + 9, ly + lh / 2 + 0.5);
            ctx.restore();
          }
        }
      });
    };

    const startPhase = performance.now();
    const animateMap = (now) => {
      if (!document.body.contains(canvas) || this.currentTab !== "artists") {
        this._originsAnimId = null;
        return;
      }
      drawMap(activeHover || activeSelected, (now - startPhase) / 1000);
      this._originsAnimId = requestAnimationFrame(animateMap);
    };
    this._originsAnimId = requestAnimationFrame(animateMap);

    const renderSpotlight = (c) => {
      if (!spotlightEl) return;
      if (!c) { spotlightEl.classList.add("hidden"); return; }
      const leaderboard = this._lastArtistLeaderboard || [];
      const topArtistsHtml = (c.topArtists || []).slice(0, 5).map(name => {
        const matchA = leaderboard.find(a => a.name === name);
        const hrs = matchA ? `${matchA.hours}h` : "";
        const init = String(name).split(/\s+/).slice(0, 2).map(w => w[0] || "").join("").toUpperCase();
        return `
          <div class="atlas-spotlight-artist" data-spot-artist="${encodeURIComponent(name)}">
            <div class="atlas-spotlight-avatar">${init}</div>
            <span style="flex:1; font-size:12.5px; color:#fff; font-weight:600;">${name}</span>
            <span style="font-size:11.5px; color:rgba(255,255,255,0.55); font-variant-numeric:tabular-nums;">${hrs}</span>
          </div>
        `;
      }).join("");

      spotlightEl.classList.remove("hidden");
      spotlightEl.innerHTML = `
        <div class="atlas-spotlight-title">
          <span style="color:${c.color};">${c.country} · Top Artists</span>
          <button id="btn-close-atlas-spot" style="background:none;border:none;color:rgba(255,255,255,0.5);cursor:pointer;font-size:11px;">Clear</button>
        </div>
        ${topArtistsHtml}
      `;
      spotlightEl.querySelector("#btn-close-atlas-spot").onclick = () => {
        activeSelected = null;
        renderSpotlight(null);
        listEl?.querySelectorAll(".atlas-row").forEach(r => { r.classList.remove("active"); r.style.opacity = "1"; });
      };
      spotlightEl.querySelectorAll("[data-spot-artist]").forEach(el => {
        el.onclick = () => {
          const name = decodeURIComponent(el.getAttribute("data-spot-artist"));
          const artist = leaderboard.find(x => x.name === name);
          if (artist) this.openArtistDrawer(artist);
        };
      });
    };

    const syncHighlight = (hit, isClick = false) => {
      if (isClick) {
        activeSelected = activeSelected === hit ? null : hit;
        renderSpotlight(activeSelected);
      } else {
        activeHover = hit;
      }
      const focus = activeHover || activeSelected;
      if (tooltipEl) {
        if (focus) {
          tooltipEl.classList.remove("hidden");
          tooltipEl.innerHTML = `<strong>${focus.country}</strong> · ${focus.hours}h (${focus.percent}%) · ${pluralize(focus.artistCount, "artist")}<br/><span>${focus.topArtists.slice(0, 3).join(", ")}</span>`;
        } else {
          tooltipEl.classList.add("hidden");
        }
      }
      if (listEl) {
        listEl.querySelectorAll(".atlas-row").forEach(row => {
          const isMatch = focus && row.dataset.country === focus.country;
          row.classList.toggle("active", Boolean(isMatch));
          row.style.opacity = focus ? (isMatch ? "1" : "0.35") : "1";
        });
      }
    };

    if (regionPills) {
      regionPills.querySelectorAll(".atlas-region-btn").forEach(btn => {
        btn.classList.toggle("active", btn.dataset.region === this._atlasRegion);
        btn.onclick = () => {
          this._atlasRegion = btn.dataset.region;
          regionPills.querySelectorAll(".atlas-region-btn").forEach(b => b.classList.toggle("active", b === btn));
        };
      });
    }

    const handlePointer = (clientX, clientY, isClick = false) => {
      const crect = canvas.getBoundingClientRect();
      const mx = clientX - crect.left;
      const my = clientY - crect.top;
      let hit = null;
      for (const c of geoCountries) {
        if (Math.hypot((c._px || 0) - mx, (c._py || 0) - my) <= Math.max(26, c._pr || 26)) {
          hit = c; break;
        }
      }
      canvas.style.cursor = hit ? "pointer" : "default";
      syncHighlight(hit, isClick);
    };

    canvas.onmousemove = e => handlePointer(e.clientX, e.clientY, false);
    canvas.onclick = e => handlePointer(e.clientX, e.clientY, true);
    canvas.onmouseleave = () => syncHighlight(null, false);

    if (listEl) {
      const maxMetric = Math.max(1, ...geoCountries.map(c => usePlays ? (c.plays || 0) : (c.hours || 0)));
      listEl.innerHTML = geoCountries.slice(0, 6).map(c => {
        const [g1, g2] = c._monoGrad || [c._monoColor || pal.accent, pal.accentRose];
        const metricVal = usePlays ? (c.plays || 0) : (c.hours || 0);
        const pctWidth = Math.max(3, Math.round((metricVal / maxMetric) * 100));
        return `
          <div class="atlas-row" data-country="${c.country}">
            <div class="atlas-row-top">
              <span class="atlas-row-name"><i style="background:${g1};"></i>${c.country}</span>
              <span class="atlas-row-stat">${usePlays ? `${formatNumber(c.plays)} plays · ${c.hours}h` : `${c.hours}h · ${c.percent}%`}</span>
            </div>
            <div class="atlas-row-bar"><span style="width:${pctWidth}%; background:linear-gradient(90deg, ${g1}, ${g2});"></span></div>
            <div class="atlas-row-sub">
              <span>${pluralize(c.artistCount, "artist")}</span>
              <span>Led by ${c.topArtists?.[0] || "—"}</span>
            </div>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll(".atlas-row").forEach(row => {
        const match = geoCountries.find(c => c.country === row.dataset.country);
        if (!match) return;
        row.onmouseenter = () => syncHighlight(match, false);
        row.onclick = () => syncHighlight(match, true);
        row.onmouseleave = () => syncHighlight(null, false);
      });
    }
  }

 renderArtistConstellation(artistsList, filteredState) {
    const canvas = document.getElementById("artist-constellation-canvas");
    if (!canvas) return;

    if (this.constellationAnimId) {
      cancelAnimationFrame(this.constellationAnimId);
      this.constellationAnimId = null;
    }

    this._lastArtistLeaderboard = artistsList;
    this._lastFilteredArtists = filteredState;

    if (!this._constellationResizeBound) {
      this._constellationResizeBound = true;
      window.addEventListener("resize", () => {
        if (this.currentTab === "artists" && this._lastArtistLeaderboard) {
          this.renderArtistConstellation(this._lastArtistLeaderboard, this._lastFilteredArtists);
        }
      });
    }

    const bannerEl = document.getElementById("constellation-hover-banner");
    const bannerText = document.getElementById("constellation-banner-text");

    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = rect.width > 0 ? rect.width : 900;
    const isMobile = width < 600;
    const height = isMobile ? 420 : (rect.height > 0 ? rect.height : 540);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    const topArtists = (artistsList || []).slice(0, 12);
    if (topArtists.length === 0) return;

    const allTracks = (filteredState && filteredState.tracks && filteredState.tracks.length > 0)
      ? filteredState.tracks
      : (this.masterState?.tracks || []);

    // 1. Identify Cultural Worlds & Exact Artist Matcher
    const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const trackMatchesArtist = (t, artistName) => {
      const norm = artistName.toLowerCase().trim();
      if (t.artists && t.artists.some(a => a.toLowerCase().trim() === norm)) return true;
      if (t.primaryArtist && t.primaryArtist.toLowerCase().trim() === norm) return true;
      if (norm === "a.r. rahman") {
        if (t.artists && t.artists.some(a => a.toLowerCase().includes("rahman"))) return true;
        if (t.artist && t.artist.toLowerCase().includes("rahman")) return true;
      }
      const regex = new RegExp("(^|[^a-zA-Z0-9])" + escapeRegex(artistName) + "($|[^a-zA-Z0-9])", "i");
      return regex.test(t.artist || "") || regex.test(t.title || "");
    };

    // 2. Precompute Real Direct Collaborations among Top Artists
    const collaborationEdges = [];
    const collabLookup = new Map(); // artistIndex -> Map(otherIndex -> edge)

    for (let i = 0; i < topArtists.length; i++) {
      collabLookup.set(i, new Map());
    }

    for (let i = 0; i < topArtists.length; i++) {
      for (let j = i + 1; j < topArtists.length; j++) {
        const nameA = topArtists[i].name;
        const nameB = topArtists[j].name;
        const sharedTracks = [];

        allTracks.forEach(t => {
          if (trackMatchesArtist(t, nameA) && trackMatchesArtist(t, nameB)) {
            sharedTracks.push(t.title);
          }
        });

        if (sharedTracks.length > 0) {
          const uniqueTitles = Array.from(new Set(sharedTracks));
          const edge = {
            i,
            j,
            artistA: nameA,
            artistB: nameB,
            count: uniqueTitles.length,
            tracks: uniqueTitles
          };
          collaborationEdges.push(edge);
          collabLookup.get(i).set(j, edge);
          collabLookup.get(j).set(i, edge);
        }
      }
    }

    // 3. Cultural World Galactic Centers & Node Physics Initialization
    const centerX = width / 2;
    const centerY = height / 2;

    const pal = this.getThemePalette();
    const worldAnchors = {
      "Indian Melodies & Indie": { x: centerX + (isMobile ? width * 0.05 : width * 0.08), y: centerY + height * 0.04, color: pal.accent },
      "Western Indie & Pop": { x: centerX - (isMobile ? width * 0.22 : width * 0.28), y: centerY - (isMobile ? height * 0.16 : height * 0.12), color: pal.accentRose },
      "J-Pop, Anime & Vocaloid": { x: centerX - (isMobile ? width * 0.20 : width * 0.24), y: centerY + (isMobile ? height * 0.22 : height * 0.26), color: pal.accentRose },
      default: { x: centerX, y: centerY, color: pal.accent }
    };

    const nodes = topArtists.map((a, i) => {
      const worldInfo = PulseAnalytics.classifyCulturalWorld({ artist: a.name, title: "" });
      const worldName = worldInfo?.name || "Indian Melodies & Indie";
      const worldColor = worldInfo?.color || pal.accent;
      const anchor = worldAnchors[worldName] || worldAnchors.default;

      // Deterministic Concentric Elliptical Orbit Geometry (Zero collisions, zero clipping)
      let radius = isMobile ? 20 : 28;
      if (i === 0) radius = isMobile ? 30 : 44;
      else if (i < 3) radius = isMobile ? 25 : 36;
      else if (i < 7) radius = isMobile ? 22 : 31;

      const padX = isMobile ? 48 : 84;
      const padTop = 56;
      const padBottom = 76;
      const safeW = Math.max(120, width - padX * 2);
      const safeH = Math.max(120, height - padTop - padBottom);

      let x = centerX;
      let y = padTop + safeH * 0.48;
      if (i >= 1 && i <= 4) {
        const angle = ((i - 1) / 4) * Math.PI * 2 - Math.PI / 4;
        x = centerX + Math.cos(angle) * (safeW * 0.25);
        y = (padTop + safeH * 0.48) + Math.sin(angle) * (safeH * 0.26);
      } else if (i >= 5) {
        const countOuter = Math.max(1, topArtists.length - 5);
        const angle = ((i - 5) / countOuter) * Math.PI * 2 + 0.2;
        x = centerX + Math.cos(angle) * (safeW * 0.46);
        y = (padTop + safeH * 0.48) + Math.sin(angle) * (safeH * 0.46);
      }
      x = Math.max(padX, Math.min(width - padX, x));
      y = Math.max(padTop, Math.min(height - padBottom, y));

      const img = new Image();
      img.referrerPolicy = "no-referrer";
      artEngine.getArtistPortrait(
        a.name,
        this.masterState.searchHistory,
        this.masterState.portraitMap,
        a.topTracks,
        newUrl => { if (newUrl) img.src = newUrl; }
      ).then(url => { if (url) img.src = url; });

      return {
        ...a,
        nodeIndex: i,
        rank: a.rank || (i + 1),
        worldName,
        worldColor,
        anchorX: anchor.x,
        anchorY: anchor.y,
        x,
        y,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
        radius,
        img
      };
    });

    // Link node references to edges
    collaborationEdges.forEach(edge => {
      edge.nodeA = nodes[edge.i];
      edge.nodeB = nodes[edge.j];
    });

    // 4. Mouse & Touch Interactions with Intelligent Settle/Wakeup (0% CPU when idle)
    let hoveredNode = null;
    let hoveredEdge = null;
    let draggedNode = null;
    let dragOffset = { x: 0, y: 0 };
    let isRunning = false;
    let frameCount = 0;
    let animTime = 0;

    const requestFrame = () => {
      if (!isRunning && this.currentTab === "artists") {
        isRunning = true;
        this.constellationAnimId = requestAnimationFrame(animate);
      }
    };

    // When artist portraits finish loading, trigger redraw
    nodes.forEach(n => {
      if (n.img) {
        n.img.onload = () => requestFrame();
      }
    });

    const distToSegment = (px, py, x1, y1, x2, y2) => {
      const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
      if (l2 === 0) return Math.hypot(px - x1, py - y1);
      let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
    };

    const updateHoverBanner = () => {
      if (!bannerText || !bannerEl) return;

      if (hoveredNode) {
        const topCollabs = [];
        collabLookup.get(hoveredNode.nodeIndex).forEach((edge, otherIdx) => {
          topCollabs.push({ name: nodes[otherIdx].name, count: edge.count });
        });
        topCollabs.sort((a, b) => b.count - a.count);

        if (topCollabs.length > 0) {
          const listStr = topCollabs.map(c => `${c.name} (${c.count} track${c.count > 1 ? "s" : ""})`).join(", ");
          bannerText.innerHTML = ` <strong>${hoveredNode.name}</strong> • ${topCollabs.length} Direct Collaborator${topCollabs.length > 1 ? "s" : ""} in Top 12: ${listStr} • <span style="opacity:0.75">Click to view profile</span>`;
        } else {
          bannerText.innerHTML = ` <strong>${hoveredNode.name}</strong> • ${hoveredNode.worldName} • ${hoveredNode.hours}h • ${hoveredNode.plays} plays • <span style="opacity:0.75">Click to view profile</span>`;
        }
        bannerEl.classList.add("active");
      } else if (hoveredEdge) {
        const trackSamples = hoveredEdge.tracks.slice(0, 3).join(", ");
        const moreCount = hoveredEdge.tracks.length - 3;
        const moreStr = moreCount > 0 ? ` + ${moreCount} more` : "";
        bannerText.innerHTML = ` <strong>${hoveredEdge.artistA} &amp; ${hoveredEdge.artistB}</strong> • ${hoveredEdge.count} Shared Songs (${trackSamples}${moreStr})`;
        bannerEl.classList.add("active");
      } else {
        bannerText.innerHTML = `Hover an artist or collaboration line to reveal shared tracks &amp; musical connections`;
        bannerEl.classList.remove("active");
      }
    };

    canvas.onmousemove = e => {
      const crect = canvas.getBoundingClientRect();
      const mx = e.clientX - crect.left;
      const my = e.clientY - crect.top;

      if (draggedNode) {
        draggedNode.x = mx + dragOffset.x;
        draggedNode.y = my + dragOffset.y;
        draggedNode.vx = 0;
        draggedNode.vy = 0;
        requestFrame();
        return;
      }

      const prevHoveredNode = hoveredNode;
      const prevHoveredEdge = hoveredEdge;

      // 1. Check node hover
      hoveredNode = null;
      for (const node of nodes) {
        if (Math.hypot(node.x - mx, node.y - my) <= node.radius + 10) {
          hoveredNode = node;
          break;
        }
      }

      // 2. If no node hovered, check collaboration edge hover
      hoveredEdge = null;
      if (!hoveredNode) {
        for (const edge of collaborationEdges) {
          const d = distToSegment(mx, my, edge.nodeA.x, edge.nodeA.y, edge.nodeB.x, edge.nodeB.y);
          if (d <= 14) {
            hoveredEdge = edge;
            break;
          }
        }
      }

      canvas.style.cursor = (hoveredNode || hoveredEdge) ? "pointer" : "default";
      if (prevHoveredNode !== hoveredNode || prevHoveredEdge !== hoveredEdge) {
        updateHoverBanner();
        requestFrame();
      }
    };

    canvas.onmouseleave = () => {
      if (hoveredNode || hoveredEdge) {
        hoveredNode = null;
        hoveredEdge = null;
        canvas.style.cursor = "default";
        updateHoverBanner();
        requestFrame();
      }
    };

    canvas.onmousedown = e => {
      const crect = canvas.getBoundingClientRect();
      const mx = e.clientX - crect.left;
      const my = e.clientY - crect.top;
      for (const node of nodes) {
        if (Math.hypot(node.x - mx, node.y - my) <= node.radius + 10) {
          draggedNode = node;
          dragOffset.x = node.x - mx;
          dragOffset.y = node.y - my;
          requestFrame();
          break;
        }
      }
    };

    const handleMouseUp = () => {
      if (draggedNode) {
        draggedNode = null;
        frameCount = 0;
        requestFrame();
      }
    };
    window.addEventListener("mouseup", handleMouseUp);

    canvas.ontouchstart = e => {
      if (!e.touches || e.touches.length === 0) return;
      const touch = e.touches[0];
      const crect = canvas.getBoundingClientRect();
      const mx = touch.clientX - crect.left;
      const my = touch.clientY - crect.top;
      for (const node of nodes) {
        if (Math.hypot(node.x - mx, node.y - my) <= node.radius + 14) {
          draggedNode = node;
          dragOffset.x = node.x - mx;
          dragOffset.y = node.y - my;
          hoveredNode = node;
          updateHoverBanner();
          requestFrame();
          e.preventDefault();
          break;
        }
      }
    };

    canvas.ontouchmove = e => {
      if (draggedNode && e.touches && e.touches.length > 0) {
        const touch = e.touches[0];
        const crect = canvas.getBoundingClientRect();
        draggedNode.x = touch.clientX - crect.left + dragOffset.x;
        draggedNode.y = touch.clientY - crect.top + dragOffset.y;
        draggedNode.vx = 0;
        draggedNode.vy = 0;
        requestFrame();
        e.preventDefault();
      }
    };

    canvas.ontouchend = () => {
      if (draggedNode) {
        draggedNode = null;
        frameCount = 0;
        requestFrame();
      }
    };

    canvas.onclick = () => {
      if (hoveredNode && !draggedNode) {
        this.openArtistDrawer(hoveredNode);
      }
    };

    const drawPill = (c, x, y, w, h, r) => {
      if (c.roundRect) {
        c.beginPath();
        c.roundRect(x, y, w, h, r);
        c.fill();
      } else {
        c.beginPath();
        c.moveTo(x + r, y);
        c.arcTo(x + w, y, x + w, y + h, r);
        c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r);
        c.arcTo(x, y, x + w, y, r);
        c.closePath();
        c.fill();
      }
    };

    const animate = () => {
      if (this.currentTab !== "artists") {
        this.constellationAnimId = null;
        isRunning = false;
        return;
      }
      frameCount++;
      animTime += 0.016;
      ctx.clearRect(0, 0, width, height);

      let totalSpeed = 0;

      // --- 1. Physics Engine (runs during settling or while dragging) ---
      const shouldRunPhysics = draggedNode || frameCount < 160;
      if (shouldRunPhysics) {
        // A. Collaborative Spring Attraction
        collaborationEdges.forEach(edge => {
          const a = edge.nodeA;
          const b = edge.nodeB;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 1;
          const targetDist = 165 - Math.min(35, edge.count * 1.5);
          const springForce = (dist - targetDist) * 0.00045 * Math.min(2.5, 1 + edge.count * 0.08);

          if (a !== draggedNode) {
            a.vx += (dx / dist) * springForce;
            a.vy += (dy / dist) * springForce;
          }
          if (b !== draggedNode) {
            b.vx -= (dx / dist) * springForce;
            b.vy -= (dy / dist) * springForce;
          }
        });

        // B. Galactic Cluster Anchor Attraction (world gravitational center)
        nodes.forEach(node => {
          if (node !== draggedNode) {
            const toAnchorX = node.anchorX - node.x;
            const toAnchorY = node.anchorY - node.y;
            node.vx += toAnchorX * 0.00035;
            node.vy += toAnchorY * 0.00035;

            // Gentle ambient celestial float only during first 80 frames
            if (frameCount < 80) {
              node.vx += Math.cos(animTime * 0.8 + node.nodeIndex) * 0.02;
              node.vy += Math.sin(animTime * 0.8 + node.nodeIndex) * 0.02;
            }
          }
        });

        // C. Multi-pass Hard Collision Repulsion (strictly prevents label & portrait overlapping)
        for (let iter = 0; iter < 4; iter++) {
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i];
            const b = nodes[j];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            const minDist = a.radius + b.radius + (isMobile ? 28 : 46); // Strict clearance buffer

            if (dist < minDist) {
              const overlap = minDist - dist;
              const nx = dx / dist;
              const ny = dy / dist;
              const factor = 0.5;
              if (a !== draggedNode) {
                a.x -= nx * overlap * factor;
                a.y -= ny * overlap * factor;
                a.vx -= nx * 0.25;
                a.vy -= ny * 0.25;
              }
              if (b !== draggedNode) {
                b.x += nx * overlap * factor;
                b.y += ny * overlap * factor;
                b.vx += nx * 0.25;
                b.vy += ny * 0.25;
              }
            }
          }
        }
      }

      // D. Velocity integration, damping & boundary enforcement
      nodes.forEach(node => {
        if (node !== draggedNode) {
          node.vx *= 0.86;
          node.vy *= 0.86;
          node.x += node.vx;
          node.y += node.vy;

          totalSpeed += Math.hypot(node.vx, node.vy);

          const padX = Math.max(node.radius + 20, isMobile ? 48 : 72);
          const padTop = Math.max(node.radius + 16, 48);
          const padBottom = Math.max(node.radius + 36, 72);
          if (node.x < padX) { node.x = padX; node.vx = Math.abs(node.vx) * 0.5; }
          if (node.x > width - padX) { node.x = width - padX; node.vx = -Math.abs(node.vx) * 0.5; }
          if (node.y < padTop) { node.y = padTop; node.vy = Math.abs(node.vy) * 0.5; }
          if (node.y > height - padBottom) { node.y = height - padBottom; node.vy = -Math.abs(node.vy) * 0.5; }
        }
      });
    }

      // --- 2. Render Layer 1: Ethereal Galaxy Filaments (Shared Sonic Worlds) ---
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          if (a.worldName === b.worldName) {
            const isHoveredWorld = hoveredNode && (hoveredNode.worldName === a.worldName);
            const isDimmed = hoveredNode && !isHoveredWorld;
            const alpha = isHoveredWorld ? 0.22 : (isDimmed ? 0.03 : 0.08);

            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([3, 7]);
            ctx.strokeStyle = a.worldColor;
            ctx.globalAlpha = alpha;
            ctx.lineWidth = 1;
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // --- 3. Render Layer 2: Direct Collaborations (Curved Bezier, Zero Resting Labels) ---
      collaborationEdges.forEach(edge => {
        const a = edge.nodeA;
        const b = edge.nodeB;
        const isHovered = (hoveredEdge === edge) ||
          (hoveredNode && (hoveredNode === a || hoveredNode === b));
        const isDimmed = hoveredNode && !isHovered;

        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const cx = midX - (b.y - a.y) * 0.12;
        const cy = midY + (b.x - a.x) * 0.12;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(cx, cy, b.x, b.y);

        if (isHovered) {
          ctx.strokeStyle = pal.accent;
          ctx.lineWidth = Math.max(2.6, 1.8 + edge.count * 0.1);
          ctx.globalAlpha = 1.0;
        } else if (isDimmed) {
          ctx.strokeStyle = pal.isLight ? "rgba(15, 23, 42, 0.12)" : "rgba(255, 255, 255, 0.10)";
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.15;
        } else {
          ctx.strokeStyle = pal.isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.10)";
          ctx.lineWidth = 1.2;
          ctx.globalAlpha = 1.0;
        }
        ctx.stroke();
        ctx.restore();

        // Show edge track count pill ONLY on active/hovered connections
        if (isHovered) {
          const qx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
          const qy = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
          ctx.save();
          const badgeText = `${edge.count} track${edge.count > 1 ? "s" : ""}`;
          ctx.font = "bold 9px Inter, -apple-system, sans-serif";
          const tw = ctx.measureText(badgeText).width;
          const pw = tw + 12;
          const ph = 16;
          ctx.fillStyle = pal.accent;
          drawPill(ctx, qx - pw / 2, qy - ph / 2, pw, ph, 8);
          ctx.fillStyle = "#FFFFFF";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(badgeText, qx, qy + 0.5);
          ctx.restore();
        }
      });

      // --- 4. Render Layer 3: Artist Nodes (Portraits, Compact Rim Badges & Labels) ---
      nodes.forEach(node => {
        const isHovered = (hoveredNode === node);
        const isConnected = hoveredNode && collabLookup.get(hoveredNode.nodeIndex).has(node.nodeIndex);
        const isDimmed = hoveredNode && !isHovered && !isConnected;
        const nodeAccent = pal.isMulti ? pal.multiPalette[node.rank % pal.multiPalette.length] : pal.accent;

        ctx.save();
        if (isDimmed) {
          ctx.globalAlpha = 0.15;
        }

        const r = isHovered ? node.radius * 1.12 : node.radius;

        ctx.save();
        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        const monoGrad = ctx.createLinearGradient(node.x - r, node.y - r, node.x + r, node.y + r);
        monoGrad.addColorStop(0, "#27272a");
        monoGrad.addColorStop(1, "#18181b");
        ctx.fillStyle = monoGrad;
        ctx.fill();

        ctx.lineWidth = isHovered ? 3 : (isConnected ? 2.2 : (node.rank === 1 ? 2.2 : 1.25));
        ctx.strokeStyle = isHovered
          ? (pal.isLight ? "#0F172A" : "#FFFFFF")
          : (isConnected ? nodeAccent : (node.rank === 1 ? nodeAccent : (pal.isLight ? "rgba(15, 23, 42, 0.25)" : "rgba(255, 255, 255, 0.22)")));
        ctx.stroke();
        ctx.clip();

        if (node.img && node.img.complete && node.img.naturalWidth > 0 && !node.img.src.startsWith("data:image/svg")) {
          ctx.drawImage(node.img, node.x - r, node.y - r, r * 2, r * 2);
        } else {
          const initials = node.name.split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
          ctx.font = `700 ${Math.round(r * 0.65)}px Inter, sans-serif`;
          ctx.fillStyle = "#e4e4e7";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(initials, node.x, node.y + 1);
        }
        ctx.restore();

        // Compact dark-glass rank chip tucked cleanly on top-right rim
        const badgeW = 24;
        const badgeH = 15;
        const badgeX = node.x + r * 0.55 - badgeW / 2;
        const badgeY = node.y - r * 0.85 - badgeH / 2;

        ctx.save();
        ctx.fillStyle = isHovered ? nodeAccent : "#18181b";
        drawPill(ctx, badgeX, badgeY, badgeW, badgeH, 7);
        ctx.strokeStyle = isHovered ? nodeAccent : "rgba(255, 255, 255, 0.2)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = "700 9px Inter, -apple-system, sans-serif";
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`#${node.rank}`, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);
        ctx.restore();

        // Artist Name & Hours Below Portrait
        ctx.save();
        ctx.textAlign = "center";
        ctx.shadowColor = pal.isLight ? "rgba(255, 255, 255, 0.9)" : "rgba(0, 0, 0, 0.95)";
        ctx.shadowBlur = 6;

        let dispName = node.name;
        const maxLen = isMobile ? 12 : 15;
        if (dispName.length > maxLen) dispName = dispName.slice(0, maxLen - 1) + "…";

        ctx.font = isHovered ? "bold 12px Inter, -apple-system, sans-serif" : (isMobile ? "600 9px Inter, -apple-system, sans-serif" : "600 11px Inter, -apple-system, sans-serif");
        ctx.fillStyle = pal.isLight
          ? (isHovered ? "#0F172A" : "rgba(15, 23, 42, 0.92)")
          : (isHovered ? "#FFFFFF" : (isConnected ? "#FFFFFF" : "rgba(255, 255, 255, 0.92)"));
        ctx.fillText(dispName, node.x, node.y + r + (isMobile ? 11 : 15));

        ctx.font = isMobile ? "500 8.5px Inter, -apple-system, sans-serif" : "500 9.5px Inter, -apple-system, sans-serif";
        ctx.fillStyle = isHovered ? pal.accentRose : (isConnected ? pal.accentRose : (pal.isLight ? "rgba(15, 23, 42, 0.65)" : "rgba(255, 255, 255, 0.65)"));
        ctx.fillText(`${node.hours}h • ${node.plays} plays`, node.x, node.y + r + (isMobile ? 22 : 28));
        ctx.restore();

        ctx.restore(); // restores globalAlpha
      });

      // Settle detection: if nodes reached equilibrium and not dragging, sleep animation to save 100% CPU
      if (!draggedNode && frameCount >= 140 && totalSpeed < 0.05) {
        isRunning = false;
        this.constellationAnimId = null;
        return;
      }

      this.constellationAnimId = requestAnimationFrame(animate);
    };

    isRunning = true;
    this.constellationAnimId = requestAnimationFrame(animate);
 }

 async openArtistDrawer(artistObj) {
    if (!artistObj) return;

    const drawer = document.getElementById("artist-slide-drawer");
    const nameEl = document.getElementById("drawer-artist-name");
    const statsEl = document.getElementById("drawer-artist-stats");
    const portraitEl = document.getElementById("drawer-artist-portrait");
    const listEl = document.getElementById("drawer-artist-tracklist");

    if (nameEl) nameEl.textContent = artistObj.name;
    if (statsEl) statsEl.textContent = `${artistObj.hours} hrs listened • ${artistObj.plays} plays • ${artistObj.uniqueTracksCount} songs`;

    const portrait = await artEngine.getArtistPortrait(
      artistObj.name,
      this.masterState.searchHistory,
      this.masterState.portraitMap,
      artistObj.topTracks
    );
    if (portraitEl) portraitEl.src = portrait;

    if (listEl) {
      listEl.innerHTML = artistObj.topTracks.map(t => {
        const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
        const mins = (t.ms / 60000).toFixed(1);
        return `
          <div class="inspector-mini-track" data-song-id="${t.id}" style="cursor:pointer;">
            <img class="inspector-mini-art" src="${art}" alt="" />
            <div class="inspector-mini-info">
              <div class="inspector-mini-title">${t.title}</div>
              <div class="inspector-mini-artist">${mins} mins • ${t.plays} plays</div>
            </div>
            <button style="background:transparent; border:none; color:var(--accent-crimson); font-size:14px; cursor:pointer;">▶</button>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll(".inspector-mini-track").forEach(row => {
        row.onclick = () => {
          const id = row.getAttribute("data-song-id");
          const track = artistObj.topTracks.find(x => x.id === id);
          if (track) this.openSongDeepDive(track);
        };
      });
    }

    if (drawer) drawer.classList.remove("hidden");
    this.renderArtistDrawerChart(artistObj);
 }

 renderArtistDrawerChart(artistObj) {
    const canvas = document.getElementById("drawer-artist-chart");
    const scopeEl = document.getElementById("drawer-artist-chart-scope");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.artistDrawer) {
      this.charts.artistDrawer.destroy();
      this.charts.artistDrawer = null;
    }

    const dayTotals = new Map();
    (artistObj.topTracks || []).forEach(t => {
      for (const [dKey, val] of Object.entries(t.days || {})) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dKey)) continue;
        const cur = dayTotals.get(dKey) || { ms: 0, plays: 0 };
        cur.ms += Number(val?.ms || 0);
        cur.plays += Number(val?.plays || 0);
        dayTotals.set(dKey, cur);
      }
    });

    const sortedDays = Array.from(dayTotals.keys()).sort();
    const useDaily = sortedDays.length > 0 && sortedDays.length <= 45;
    const rankByPlays = PulseAnalytics.prefs?.rankBy === "plays";

    let labels = [];
    let values = [];
    if (useDaily) {
      labels = sortedDays.map(d => formatDateFull(d).replace(/, \d{4}$/, ""));
      values = sortedDays.map(d => {
        const v = dayTotals.get(d);
        return rankByPlays ? v.plays : Number((v.ms / 3600000).toFixed(2));
      });
    } else {
      const monthTotals = new Map();
      sortedDays.forEach(d => {
        const ym = d.slice(0, 7);
        const cur = monthTotals.get(ym) || { ms: 0, plays: 0 };
        const dv = dayTotals.get(d);
        cur.ms += dv.ms;
        cur.plays += dv.plays;
        monthTotals.set(ym, cur);
      });
      const sortedMonths = Array.from(monthTotals.keys()).sort();
      labels = sortedMonths.map(ym => formatMonthLabel(ym, "short", false));
      values = sortedMonths.map(ym => {
        const v = monthTotals.get(ym);
        return rankByPlays ? v.plays : Number((v.ms / 3600000).toFixed(2));
      });
    }

    if (scopeEl) {
      scopeEl.textContent = rankByPlays ? "Plays" : "Hours";
    }

    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue("--accent-crimson").trim() || "#FA243C";
    const accentRgb = cs.getPropertyValue("--accent-rgb").trim() || "250, 36, 60";
    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 150);
    grad.addColorStop(0, `rgba(${accentRgb}, 0.35)`);
    grad.addColorStop(1, `rgba(${accentRgb}, 0.0)`);

    this.charts.artistDrawer = new Chart(ctx, {
      type: "line",
      data: {
        labels: labels.length ? labels : ["No data"],
        datasets: [{
          label: artistObj.name,
          data: values.length ? values : [0],
          borderColor: accent,
          backgroundColor: grad,
          borderWidth: 2,
          pointRadius: 0,
          pointHitRadius: 12,
          pointHoverRadius: 5,
          pointBackgroundColor: accent,
          tension: 0.35,
          fill: true
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(24, 24, 27, 0.96)",
            titleColor: "#FFFFFF",
            bodyColor: "#E4E4E7",
            borderColor: "rgba(255,255,255,0.14)",
            borderWidth: 1,
            callbacks: {
              label: (c) => rankByPlays ? `${c.parsed.y} plays` : `${c.parsed.y} hrs`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255,255,255,0.48)", font: { size: 10 }, maxTicksLimit: 6 }
          },
          y: {
            beginAtZero: true,
            grid: { color: "rgba(255,255,255,0.06)" },
            ticks: { color: "rgba(255,255,255,0.48)", font: { size: 10 }, maxTicksLimit: 4 }
          }
        }
      }
    });
 }

 /**
   * =========================================================================
   * TAB 4: Songs & Albums / Library (Reactive Search, Sort & Filters)
   * =========================================================================
   */
 renderTabSongsAlbums(filtered) {
    this.renderLibraryToolbar();
    this.filterAndRenderLibrary();
 }

 renderLibraryToolbar() {
    // 1. Subtab switcher (5 Subtabs: Songs, Albums, Daily Rituals, Single-Day Obsessions, Skipped/Partial)
    const switcherBtns = document.querySelectorAll("#library-view-switcher .time-pill-btn");
    switcherBtns.forEach(btn => {
      btn.onclick = () => {
        switcherBtns.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.activeLibraryTab = btn.getAttribute("data-subtab");
        this.filterAndRenderLibrary();
      };
    });

    // 2. Search input & clear button
    const searchInput = document.getElementById("library-search-input");
    const clearBtn = document.getElementById("library-search-clear");

    if (searchInput) {
      searchInput.oninput = e => {
        this.librarySearchQuery = e.target.value.toLowerCase().trim();
        if (clearBtn) clearBtn.classList.toggle("hidden", this.librarySearchQuery.length === 0);
        this.filterAndRenderLibrary();
      };
    }

    if (clearBtn && searchInput) {
      clearBtn.onclick = () => {
        searchInput.value = "";
        this.librarySearchQuery = "";
        clearBtn.classList.add("hidden");
        this.filterAndRenderLibrary();
      };
    }

    // 3. Custom Apple Music Liquid Glass Dropdown Selector
    const wrap = document.getElementById("library-sort-dropdown-wrap");
    const trigger = document.getElementById("sort-dropdown-trigger");
    const menu = document.getElementById("sort-dropdown-menu");
    const label = document.getElementById("sort-selected-label");
    const controlCenter = document.querySelector(".library-control-center");

    const closeDropdown = () => {
      if (menu) menu.classList.add("hidden");
      if (trigger) {
        trigger.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
      }
      if (wrap) wrap.classList.remove("open");
      if (controlCenter) controlCenter.classList.remove("dropdown-open");
    };

    if (trigger && menu) {
      trigger.onclick = e => {
        e.stopPropagation();
        const isOpen = !menu.classList.contains("hidden");
        menu.classList.toggle("hidden", isOpen);
        trigger.classList.toggle("open", !isOpen);
        trigger.setAttribute("aria-expanded", String(!isOpen));
        if (wrap) wrap.classList.toggle("open", !isOpen);
        if (controlCenter) controlCenter.classList.toggle("dropdown-open", !isOpen);
      };

      menu.querySelectorAll(".glass-select-option").forEach(opt => {
        opt.onclick = e => {
          e.stopPropagation();
          const val = opt.getAttribute("data-value");
          const optText = opt.querySelector("span")?.textContent || val;
          this.librarySortBy = val;

          if (label) label.textContent = optText;
          menu.querySelectorAll(".glass-select-option").forEach(o => o.classList.toggle("active", o === opt));

          closeDropdown();
          this.filterAndRenderLibrary();
        };
      });

      if (!this._dropdownDocClickAttached) {
        this._dropdownDocClickAttached = true;
        document.addEventListener("click", ev => {
          if (!ev.target.closest("#library-sort-dropdown-wrap")) {
            closeDropdown();
          }
        });
        document.addEventListener("keydown", ev => {
          if (ev.key === "Escape") {
            closeDropdown();
          }
        });
      }
    }

    // 4. Cultural / Sonic World Filter Pills
    const worldPills = document.querySelectorAll("#library-world-pills .world-filter-pill");
    worldPills.forEach(pill => {
      pill.onclick = () => {
        worldPills.forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        this.libraryGenreFilter = pill.getAttribute("data-world");
        this.filterAndRenderLibrary();
      };
    });
 }

 filterAndRenderLibrary() {
    // 1. Scoped tracks by active master timeframe
    const filteredState = PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);
    let tracks = [...filteredState.tracks];

    // 2. Update Scope Indicator Pill
    const scopeEl = document.getElementById("library-scope-indicator");
    if (scopeEl) {
      if (this.masterTimeMode === "all-time" || this.currentTimeframe === "all") {
        scopeEl.textContent = " Scope: All-Time";
      } else if (this.masterTimeMode === "yearly") {
        scopeEl.textContent = ` Scope: Year ${this.selectedYear || "2026"}`;
      } else if (this.masterTimeMode === "monthly") {
        scopeEl.textContent = ` Scope: ${this.formatMonthName(this.selectedMonth)}`;
      } else if (this.masterTimeMode === "weekly") {
        scopeEl.textContent = ` Scope: ${this.formatWeekLabel(this.selectedWeekKey)}`;
      } else if (this.masterTimeMode === "daily") {
        scopeEl.textContent = ` Scope: ${this.formatDateLong(this.selectedDayDate)}`;
      }
    }

    // Search query filter
    if (this.librarySearchQuery) {
      tracks = tracks.filter(t => 
        (t.title || "").toLowerCase().includes(this.librarySearchQuery) ||
        (t.artist || "").toLowerCase().includes(this.librarySearchQuery) ||
        (t.album || "").toLowerCase().includes(this.librarySearchQuery)
      );
    }

    // Genre filter
    if (this.libraryGenreFilter !== "all") {
      tracks = tracks.filter(t => {
        const world = PulseAnalytics.classifyCulturalWorld(t);
        return world.name === this.libraryGenreFilter;
      });
    }

    // Helper for Single-Day Binge calculation
    const getTrackBingeRatio = t => {
      let maxD = 0;
      if (t.days) {
        for (const v of Object.values(t.days)) {
          if ((v.ms || 0) > maxD) maxD = v.ms;
        }
      }
      return t.ms > 0 ? (maxD / t.ms) : 0;
    };

    // Sort tracks
    tracks.sort((a, b) => {
      if (this.librarySortBy === "hours-desc") return (b.ms || 0) - (a.ms || 0);
      if (this.librarySortBy === "plays-desc") return (b.plays || 0) - (a.plays || 0);
      if (this.librarySortBy === "days-desc") {
        const da = a.days ? Object.keys(a.days).length : 0;
        const db = b.days ? Object.keys(b.days).length : 0;
        return db - da || (b.ms || 0) - (a.ms || 0);
      }
      if (this.librarySortBy === "binge-desc") {
        const ba = getTrackBingeRatio(a);
        const bb = getTrackBingeRatio(b);
        return bb - ba || (b.ms || 0) - (a.ms || 0);
      }
      if (this.librarySortBy === "recent-desc") return (b.last || 0) - (a.last || 0);
      if (this.librarySortBy === "title-asc") return (a.title || "").localeCompare(b.title || "");
      return 0;
    });

    const counter = document.getElementById("library-results-counter");
    if (counter) {
      counter.textContent = `Showing ${tracks.length} songs in scope`;
    }

    // Switch view containers across all 5 subtabs
    document.getElementById("view-library-songs")?.classList.toggle("hidden", this.activeLibraryTab !== "all-songs");
    document.getElementById("view-library-albums")?.classList.toggle("hidden", this.activeLibraryTab !== "albums");
    document.getElementById("view-library-consistent")?.classList.toggle("hidden", this.activeLibraryTab !== "consistent");
    document.getElementById("view-library-obsessions")?.classList.toggle("hidden", this.activeLibraryTab !== "obsessions");
    document.getElementById("view-library-skipped")?.classList.toggle("hidden", this.activeLibraryTab !== "skipped");

    if (this.activeLibraryTab === "all-songs") {
      this.renderLibrarySongsList(tracks);
    } else if (this.activeLibraryTab === "albums") {
      this.renderLibraryAlbumsGrid(tracks);
    } else if (this.activeLibraryTab === "consistent") {
      this.renderLibraryConsistentList(tracks);
    } else if (this.activeLibraryTab === "obsessions") {
      this.renderLibraryObsessionsList(tracks);
    } else if (this.activeLibraryTab === "skipped") {
      this.renderLibrarySkippedList(tracks);
    }
 }

 renderLibrarySongsList(tracks) {
    const container = document.getElementById("library-songs-rows");
    if (!container) return;

    if (tracks.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 48px 16px; color: var(--text-secondary); font-size: 13.5px;">
          No songs found matching your search or filters in this timeframe.
        </div>
      `;
      return;
    }

    const limit = this.librarySongLimit || 100;
    const visibleTracks = tracks.slice(0, limit);

    container.innerHTML = visibleTracks.map((t, idx) => {
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const hoursText = (t.ms / 3600000).toFixed(1) + "h";
      const daysCount = t.days ? Object.keys(t.days).length : 0;

      // Single-Day Binge % calculation
      let maxDayMs = 0;
      if (t.days) {
        for (const val of Object.values(t.days)) {
          if ((val.ms || 0) > maxDayMs) maxDayMs = val.ms;
        }
      }
      const bingePct = t.ms > 0 ? Math.min(100, Math.round((maxDayMs / t.ms) * 100)) : 100;

      // Dynamic Right-side column based on active sort
      let mainBadgeHtml = "";
      let subStatHtml = "";

      if (this.librarySortBy === "days-desc") {
        // When Most Consistent (Days) is selected: streak day on top with plays and hours in small gray down
        mainBadgeHtml = `<span class="loyalty-pill loyalty-pill-ritual"> ${daysCount} Days</span>`;
        subStatHtml = `<span class="track-sub-stat">${t.plays} plays • ${hoursText}</span>`;
      } else if (this.librarySortBy === "binge-desc") {
        // Single-day obsession badge with plays and hours in small gray down
        mainBadgeHtml = `<span class="loyalty-pill loyalty-pill-binge"> ${bingePct}% in 1 Day</span>`;
        subStatHtml = `<span class="track-sub-stat">${t.plays} plays • ${hoursText}</span>`;
      } else if (this.librarySortBy === "plays-desc") {
        mainBadgeHtml = `<span class="track-plays-text">${t.plays} plays</span>`;
        subStatHtml = `<span class="track-sub-stat">${hoursText} • ${daysCount} days</span>`;
      } else if (this.librarySortBy === "recent-desc") {
        const lastDate = t.last ? new Date(t.last).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "Recent";
        mainBadgeHtml = `<span class="track-plays-text">${lastDate}</span>`;
        subStatHtml = `<span class="track-sub-stat">${t.plays} plays • ${hoursText}</span>`;
      } else {
        // hours-desc or title-asc
        mainBadgeHtml = `<span class="track-plays-text">${hoursText}</span>`;
        subStatHtml = `<span class="track-sub-stat">${t.plays} plays • ${daysCount} days</span>`;
      }

      return `
        <div class="apple-track-row" data-track-id="${t.id}">
          <span class="track-col-rank">${idx + 1}</span>
          <div class="track-art-box">
            <img ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="track-hover-play">▶</div>
          </div>
          <div class="track-col-title-artist">
            <div class="track-row-title">${t.title}</div>
            <div class="track-row-artist">${t.artist}</div>
          </div>
          <div class="track-col-album">${t.album || "Single"}</div>
          <div class="track-col-plays-time">
            ${mainBadgeHtml}
            ${subStatHtml}
          </div>
        </div>
      `;
    }).join("") + (tracks.length > limit
      ? `<button class="btn-load-more-tracks" id="btn-load-more-songs">Show More (${Math.min(100, tracks.length - limit)} of ${tracks.length - limit} remaining)</button>`
      : "");

    container.querySelectorAll(".apple-track-row").forEach(row => {
      const id = row.getAttribute("data-track-id");
      const track = tracks.find(x => x.id === id);
      if (!track) return;
      const artBox = row.querySelector(".track-art-box");
      if (artBox) {
        artBox.onclick = e => {
          e.stopPropagation();
          const art = artEngine.getTrackArtworkUrl(track, this.masterState.artMap);
          const previewUrl = this.masterState.artMap[track.id]?.previewUrl || null;
          pulsePlayer.playTrack(track, art, previewUrl);
        };
      }
      row.onclick = () => this.openSongDeepDive(track);
    });

    const loadMoreBtn = document.getElementById("btn-load-more-songs");
    if (loadMoreBtn) {
      loadMoreBtn.onclick = () => {
        this.librarySongLimit = limit + 100;
        this.renderLibrarySongsList(tracks);
      };
    }
 }

 renderLibraryAlbumsGrid(tracks) {
    const grid = document.getElementById("library-albums-grid");
    if (!grid) return;

    const albumMap = new Map();
    tracks.forEach(track => {
      const name = track.album || "Single / Unspecified";
      if (!albumMap.has(name)) {
        albumMap.set(name, {
          album: name,
          artist: track.primaryArtist,
          id: track.id,
          art: track.art,
          totalMs: 0,
          totalPlays: 0,
          tracks: []
        });
      }
      const alb = albumMap.get(name);
      alb.totalMs += track.ms || 0;
      alb.totalPlays += track.plays || 0;
      alb.tracks.push(track);
    });

    const albums = Array.from(albumMap.values()).sort((a, b) => b.totalMs - a.totalMs);

    grid.innerHTML = albums.map(alb => {
      const art = artEngine.getTrackArtworkUrl(alb, this.masterState.artMap);
      const hours = (alb.totalMs / 3600000).toFixed(1);
      return `
        <div class="album-apple-card" data-album-name="${encodeURIComponent(alb.album)}">
          <img class="album-art-square" ${this.artImgAttrs(alb.id)} src="${art}" alt="" />
          <div class="album-apple-title">${alb.album}</div>
          <div class="album-apple-artist">${alb.artist}</div>
          <div class="album-apple-time">${hours}h • ${alb.tracks.length} tracks</div>
        </div>
      `;
    }).join("");

    grid.querySelectorAll(".album-apple-card").forEach(card => {
      const name = decodeURIComponent(card.getAttribute("data-album-name"));
      const alb = albums.find(a => a.album === name);
      card.onclick = () => { if (alb) this.openAlbumDeepDive(alb); };
    });
 }

 renderLibraryConsistentList(tracks) {
    const container = document.getElementById("library-consistent-rows");
    if (!container) return;

    const consistent = [...tracks]
      .map(t => {
        const daysCount = t.days ? Object.keys(t.days).length : 0;
        return { ...t, daysCount };
      })
      .filter(t => t.daysCount >= 2)
      .sort((a, b) => b.daysCount - a.daysCount || b.ms - a.ms);

    if (consistent.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: var(--text-tertiary); font-size: 13px;">
          No multi-day consistent songs recorded in this timeframe.
        </div>
      `;
      return;
    }

    container.innerHTML = consistent.slice(0, 60).map((t, idx) => {
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const hoursText = (t.ms / 3600000).toFixed(1) + "h";

      return `
        <div class="apple-track-row" data-track-id="${t.id}">
          <span class="track-col-rank">#${idx + 1}</span>
          <div class="track-art-box">
            <img ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="track-hover-play">▶</div>
          </div>
          <div class="track-col-title-artist">
            <div class="track-row-title">${t.title}</div>
            <div class="track-row-artist">${t.artist}</div>
          </div>
          <div class="track-col-album">${t.album || "Single"}</div>
          <div class="track-col-plays-time">
            <span class="loyalty-pill loyalty-pill-ritual"> ${t.daysCount} Days</span>
            <span class="track-sub-stat">${t.plays} plays • ${hoursText}</span>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".apple-track-row").forEach(row => {
      const id = row.getAttribute("data-track-id");
      const track = consistent.find(x => x.id === id);
      row.onclick = () => { if (track) this.openSongDeepDive(track); };
    });
 }

 renderLibraryObsessionsList(tracks) {
    const container = document.getElementById("library-obsessions-rows");
    if (!container) return;

    const obsessions = [...tracks]
      .map(t => {
        let maxDayMs = 0;
        let peakDate = "";
        if (t.days) {
          for (const [d, val] of Object.entries(t.days)) {
            if ((val.ms || 0) > maxDayMs) {
              maxDayMs = val.ms;
              peakDate = d;
            }
          }
        }
        const bingePct = t.ms > 0 ? Math.min(100, Math.round((maxDayMs / t.ms) * 100)) : 100;
        return { ...t, bingePct, maxDayMs, peakDate };
      })
      .filter(t => t.bingePct >= 40 && (t.ms >= 10 * 60000 || t.plays >= 2))
      .sort((a, b) => b.bingePct - a.bingePct || b.ms - a.ms);

    if (obsessions.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: var(--text-tertiary); font-size: 13px;">
          No single-day binge obsessions found in this timeframe.
        </div>
      `;
      return;
    }

    container.innerHTML = obsessions.slice(0, 60).map((t, idx) => {
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const hoursText = (t.ms / 3600000).toFixed(1) + "h";
      const peakFormatted = t.peakDate ? this.formatDateShort(t.peakDate) : "";

      return `
        <div class="apple-track-row" data-track-id="${t.id}">
          <span class="track-col-rank">#${idx + 1}</span>
          <div class="track-art-box">
            <img ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="track-hover-play">▶</div>
          </div>
          <div class="track-col-title-artist">
            <div class="track-row-title">${t.title}</div>
            <div class="track-row-artist">${t.artist} ${peakFormatted ? `<span style="color:var(--text-tertiary); font-size:11.5px;">• Peak on ${peakFormatted}</span>` : ""}</div>
          </div>
          <div class="track-col-album">${t.album || "Single"}</div>
          <div class="track-col-plays-time">
            <span class="loyalty-pill loyalty-pill-binge"> ${t.bingePct}% in 1 Day</span>
            <span class="track-sub-stat">${t.plays} plays • ${hoursText}</span>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".apple-track-row").forEach(row => {
      const id = row.getAttribute("data-track-id");
      const track = obsessions.find(x => x.id === id);
      row.onclick = () => { if (track) this.openSongDeepDive(track); };
    });
 }

 renderLibrarySkippedList(tracks) {
    const container = document.getElementById("library-skipped-rows");
    if (!container) return;

    // Skipped / partial tracks: tracks with partial playtime or zero full completions
    const skippedTracks = [...tracks]
      .filter(t => (t.ms > 0 && t.plays === 0) || (t.skips && t.skips > 0) || (t.partials && t.partials > 0))
      .sort((a, b) => (b.ms || 0) - (a.ms || 0));

    // Fallback if no pure 0-play tracks: show lowest play-to-time ratio tracks
    const displayList = skippedTracks.length > 0 ? skippedTracks : tracks.filter(t => t.plays <= 1 && t.ms > 0);

    if (displayList.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; color: var(--text-tertiary); font-size: 13px;">
          No skipped or partial tracks recorded in this timeframe.
        </div>
      `;
      return;
    }

    container.innerHTML = displayList.slice(0, 60).map((t, idx) => {
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const mins = Math.round((t.ms || 0) / 60000);
      const hoursText = (t.ms / 3600000).toFixed(1) + "h";

      return `
        <div class="apple-track-row" data-track-id="${t.id}">
          <span class="track-col-rank">${idx + 1}</span>
          <div class="track-art-box">
            <img ${this.artImgAttrs(t.id)} src="${art}" alt="" />
            <div class="track-hover-play">▶</div>
          </div>
          <div class="track-col-title-artist">
            <div class="track-row-title">${t.title}</div>
            <div class="track-row-artist">${t.artist}</div>
          </div>
          <div class="track-col-album">${t.album || "Single"}</div>
          <div class="track-col-plays-time">
            <span class="loyalty-pill loyalty-pill-binge" style="background:rgba(255,255,255,0.06); color:rgba(255,255,255,0.75); border-color:rgba(255,255,255,0.12);">
               ${mins}m Partial
            </span>
            <span class="track-sub-stat">${t.plays} completed • ${hoursText}</span>
          </div>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".apple-track-row").forEach(row => {
      const id = row.getAttribute("data-track-id");
      const track = displayList.find(x => x.id === id);
      row.onclick = () => { if (track) this.openSongDeepDive(track); };
    });
 }

 /**
   * Song Deep-Dive Modal
   */
 openSongDeepDive(track) {
    if (!track) return;

    const modal = document.getElementById("song-deepdive-modal");
    const artEl = document.getElementById("deepdive-song-art");
    const titleEl = document.getElementById("deepdive-song-title");
    const artistEl = document.getElementById("deepdive-song-artist");
    const albumEl = document.getElementById("deepdive-song-album");
    const hoursChip = document.getElementById("deepdive-chip-hours");
    const playsChip = document.getElementById("deepdive-chip-plays");
    const daysChip = document.getElementById("deepdive-chip-days");

    const artUrl = artEngine.getTrackArtworkUrl(track, this.masterState.artMap);
    if (artEl) artEl.src = artUrl;
    if (titleEl) titleEl.textContent = track.title || "Song Title";
    if (artistEl) artistEl.textContent = track.artist || "Artist";
    if (albumEl) albumEl.textContent = track.album || "Single";

    const mins = Math.round((track.ms || 0) / 60000);
    const hours = ((track.ms || 0) / 3600000).toFixed(1);
    const daysCount = track.days ? Object.keys(track.days).length : 0;

    if (hoursChip) hoursChip.textContent = `${hours}h (${mins} mins)`;
    if (playsChip) playsChip.textContent = `${track.plays || 0} plays`;
    if (daysChip) daysChip.textContent = `${daysCount} active days`;

    // Audio preview & YouTube triggers
    const playTrigger = document.getElementById("deepdive-play-trigger");
    const listenNowBtn = document.getElementById("deepdive-listen-now-btn");
    const youtubeBtn = document.getElementById("deepdive-youtube-btn");

    const handlePlay = () => {
      const previewUrl = this.masterState.artMap[track.id]?.previewUrl || null;
      pulsePlayer.playTrack(track, artUrl, previewUrl);
    };

    if (playTrigger) playTrigger.onclick = handlePlay;
    if (listenNowBtn) listenNowBtn.onclick = handlePlay;
    if (youtubeBtn) {
      youtubeBtn.onclick = () => {
        window.open(`https://www.youtube.com/watch?v=${track.id}`, "_blank");
      };
    }

    if (modal) modal.classList.remove("hidden");
    this.renderSongDailyHistoryChart(track);
 }

 renderSongDailyHistoryChart(track) {
    const canvas = document.getElementById("chart-deepdive-daily-history");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.songDailyHistory) this.charts.songDailyHistory.destroy();

    const daysEntries = Object.entries(track.days || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const labels = daysEntries.map(e => formatDateFull(e[0]).replace(/, \d{4}$/, ""));
    const dataValues = daysEntries.map(e => Math.round((e[1].ms || 0) / 60000));

    const pal = this.getThemePalette();
    this.charts.songDailyHistory = new Chart(canvas, {
      type: "bar",
      data: {
        labels: labels.length > 0 ? labels : ["No Days"],
        datasets: [
          {
            data: dataValues.length > 0 ? dataValues : [0],
            backgroundColor: pal.isMulti
              ? dataValues.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : `rgba(${pal.accentRgb}, 0.82)`,
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              label: ctx => ` ${ctx.parsed.y} mins played`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 } }
          },
          y: {
            grid: { color: pal.gridColor },
            ticks: { color: pal.tickColor, font: { family: "Inter", size: 10 }, callback: v => `${v}m` }
          }
        }
      }
    });
 }

 /**
   * Album Deep-Dive Modal
   */
 openAlbumDeepDive(albumObj) {
    if (!albumObj) return;

    const modal = document.getElementById("album-deepdive-modal");
    const artEl = document.getElementById("album-deepdive-art");
    const titleEl = document.getElementById("album-deepdive-title");
    const artistEl = document.getElementById("album-deepdive-artist");
    const metaEl = document.getElementById("album-deepdive-meta");
    const listEl = document.getElementById("album-deepdive-tracklist");

    const artUrl = artEngine.getTrackArtworkUrl(albumObj, this.masterState.artMap);
    if (artEl) artEl.src = artUrl;
    if (titleEl) titleEl.textContent = albumObj.album;
    if (artistEl) artistEl.textContent = albumObj.artist;
    if (metaEl) metaEl.textContent = `${(albumObj.totalMs / 3600000).toFixed(1)} hrs • ${albumObj.tracks.length} songs`;

    if (listEl) {
      listEl.innerHTML = albumObj.tracks.map((t, idx) => {
        const mins = Math.round((t.ms || 0) / 60000);
        return `
          <div class="inspector-mini-track" data-track-id="${t.id}" style="cursor:pointer;">
            <span style="font-family:var(--font-mono); font-size:12px; color:var(--text-tertiary); width:20px;">${idx + 1}</span>
            <div class="inspector-mini-info">
              <div class="inspector-mini-title">${t.title}</div>
              <div class="inspector-mini-artist">${mins} mins • ${t.plays} plays</div>
            </div>
            <button style="background:transparent; border:none; color:var(--accent-crimson); font-size:14px; cursor:pointer;">▶</button>
          </div>
        `;
      }).join("");

      listEl.querySelectorAll(".inspector-mini-track").forEach(item => {
        const id = item.getAttribute("data-track-id");
        const track = albumObj.tracks.find(x => x.id === id);
        item.onclick = () => { if (track) this.openSongDeepDive(track); };
      });
    }

    if (modal) modal.classList.remove("hidden");
 }

 /**
   * =========================================================================
   * TAB 5: DNA & Audio Rig (Sonic Worlds, EQ & Search Strip)
   * =========================================================================
   */
 renderTabDnaRig(filtered) {
    const cultural = PulseAnalytics.computeCulturalWorldsAndGraph(filtered);

    this.renderSonicWorldsChart(cultural);

    const breakdownList = document.getElementById("sonic-worlds-breakdown-list");
    if (breakdownList) {
      breakdownList.innerHTML = cultural.culturalDistribution.map(c => `
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; color:var(--text-secondary);">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="width:8px; height:8px; border-radius:50%; background:${c.color};"></span>
            <span>${c.name}</span>
          </div>
          <span style="font-family:var(--font-mono); color:#fff; font-weight:600;">${c.percent}%</span>
        </div>
      `).join("");
    }

    this.renderAudiophileEqChart(filtered);

    const carousel = document.getElementById("search-discovery-carousel");
    if (carousel && this.masterState.searchHistory) {
      carousel.innerHTML = this.masterState.searchHistory.slice(0, 15).map(item => {
        const art = artEngine.upscaleGoogleImageUrl(item.artworkUrl) || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=200";
        return `
          <div class="search-chip-card">
            <img class="search-chip-art" src="${art}" alt="" />
            <div>
              <div class="search-chip-title">${item.title}</div>
              <div class="search-chip-sub">${item.subtitle || item.entityType}</div>
            </div>
          </div>
        `;
      }).join("");
    }
 }

 renderSonicWorldsChart(culturalData) {
    const canvas = document.getElementById("chart-sonic-worlds");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.sonicWorlds) this.charts.sonicWorlds.destroy();

    const pal = this.getThemePalette();
    this.charts.sonicWorlds = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: culturalData.culturalDistribution.map(c => c.name),
        datasets: [
          {
            data: culturalData.culturalDistribution.map(c => c.percent),
            backgroundColor: pal.isMulti
              ? culturalData.culturalDistribution.map((_, i) => pal.multiPalette[i % pal.multiPalette.length])
              : culturalData.culturalDistribution.map(c => c.color),
            borderColor: pal.borderSurface,
            borderWidth: 3,
            cutout: "70%"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 320, easing: "easeOutQuart" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            borderColor: pal.tooltipBorder,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderWidth: 1,
            callbacks: {
              label: ctx => ` ${ctx.label}: ${ctx.parsed}%`
            }
          }
        }
      }
    });
 }

 renderAudiophileEqChart(filtered = null) {
    const canvas = document.getElementById("chart-audiophile-eq");
    const subEl = document.getElementById("discovery-evolution-sub");
    const toggleEl = document.getElementById("discovery-mode-toggle");
    const spotEl = document.getElementById("discovery-spotlight-strip");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.audiophileEq) this.charts.audiophileEq.destroy();

    const state = filtered || PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);
    const evo = PulseAnalytics.computeDiscoveryEvolution(this.masterState, state);
    const months = evo.months || [];
    const stats = evo.stats || {};

    if (!this._discMode) this._discMode = "pct";

    if (subEl) {
      if (stats.peakDiscovery && stats.mostLoyal) {
        const pkLbl = formatMonthLabel(stats.peakDiscovery.month, "short", false);
        const pkPct = stats.peakDiscovery.newPct;
        const mlLbl = formatMonthLabel(stats.mostLoyal.month, "short", false);
        subEl.textContent = `Post-baseline avg: ${stats.avgNewPct}% new · Peak discovery: ${pkLbl} (${pkPct}%) · Most loyal: ${mlLbl} (${stats.mostLoyal.returningPct}%)`;
      } else {
        subEl.textContent = "All-time canonical track fingerprinting across your archive";
      }
    }

    const labels = months.map(m => formatMonthLabel(m.month, "short", this.masterTimeMode === "yearly"));
    const isTracksMode = this._discMode === "tracks";
    const isPctMode = this._discMode === "pct";

    const pal = this.getThemePalette();
    const ctx2d = canvas.getContext("2d");
    const makeVertGrad = (topHex, botHex, alpha = 1) => {
      if (!ctx2d) return topHex;
      const g = ctx2d.createLinearGradient(0, 0, 0, 280);
      const toRgba = (hex, a) => {
        const c = hex.replace("#", "");
        const n = parseInt(c, 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
      };
      g.addColorStop(0, toRgba(topHex, alpha));
      g.addColorStop(1, toRgba(botHex, alpha));
      return g;
    };

    const retFull = pal.isLight ? makeVertGrad("#94A3B8", "#64748B", 0.88) : makeVertGrad("#52525B", "#3F3F46", 0.94);
    const retDim = pal.isLight ? makeVertGrad("#94A3B8", "#64748B", 0.28) : makeVertGrad("#52525B", "#3F3F46", 0.30);
    const newFull = pal.isMulti ? makeVertGrad("#06B6D4", "#6366F1", 0.96) : makeVertGrad(pal.accentRose, pal.accent, 0.96);
    const newDim = pal.isMulti ? makeVertGrad("#06B6D4", "#6366F1", 0.30) : makeVertGrad(pal.accentRose, pal.accent, 0.30);

    const datasets = isTracksMode ? [
      {
        label: "New Discoveries",
        data: months.map(m => m.uniqueNewCount),
        backgroundColor: months.map(m => m.isBaseline ? newDim : newFull),
        borderRadius: 6,
        borderWidth: 1,
        borderColor: pal.borderSurface
      }
    ] : [
      {
        label: "Returning Favorites",
        data: months.map(m => isPctMode ? m.returningPct : m.returningPlays),
        backgroundColor: months.map(m => m.isBaseline ? retDim : retFull),
        borderRadius: 4,
        borderSkipped: false,
        borderWidth: 2,
        borderColor: pal.borderSurface
      },
      {
        label: "New Discoveries",
        data: months.map(m => isPctMode ? m.newPct : m.newPlays),
        backgroundColor: months.map(m => m.isBaseline ? newDim : newFull),
        borderRadius: 4,
        borderSkipped: false,
        borderWidth: 2,
        borderColor: pal.borderSurface
      }
    ];

    const formatCompactDur = (ms) => {
      const mins = Math.max(1, Math.round((ms || 0) / 60000));
      if (mins < 60) return `${mins}m`;
      const h = Math.floor(mins / 60);
      const rm = mins % 60;
      return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
    };

    const renderSpotlight = (m) => {
      if (!spotEl || !m) { spotEl?.classList.add("hidden"); return; }
      // Strictly sorted most-played first (plays DESC, then ms DESC)
      const list = [...(m.newTracks || [])]
        .sort((a, b) => ((b.monthPlays || 0) - (a.monthPlays || 0)) || ((b.monthMs || 0) - (a.monthMs || 0)))
        .slice(0, 8);

      spotEl.classList.remove("hidden");
      spotEl.innerHTML = `
        <div class="disc-spot-header">
          <div class="disc-spot-title-wrap">
            <span class="disc-spot-title">Top New Discoveries · <strong>${formatMonthFull(m.month)}</strong>${m.isBaseline ? ` <span class="disc-baseline-tag">Baseline</span>` : ""}</span>
            <span class="disc-count-pill">${pluralize(m.uniqueNewCount, "new song")}</span>
          </div>
          <span class="disc-spot-hint">Click any month bar to switch</span>
        </div>
        ${list.length === 0
          ? `<div class="disc-empty-msg">No new discoveries recorded in ${formatMonthFull(m.month)}.</div>`
          : `<div class="disc-spot-grid">
              ${list.map((t, ti) => {
                const art = artEngine.getTrackArtworkUrl(t, this.masterState?.artMap, null, { size: "thumb" }) || artEngine.fallbackSvgUri;
                const rankStr = String(ti + 1).padStart(2, "0");
                const durStr = formatCompactDur(t.monthMs);
                const safeTitle = String(t.title || "").replace(/"/g, "&quot;");
                const safeArtist = String(t.artist || "").replace(/"/g, "&quot;");
                return `
                  <div class="disc-spot-card">
                    <span class="disc-spot-rank">${rankStr}</span>
                    <div class="disc-spot-art-wrap" data-disc-play="${ti}" role="button" tabindex="0" aria-label="Play ${safeTitle}">
                      <img class="disc-spot-art" src="${art}" alt="${safeTitle}" loading="lazy" onerror="this.onerror=null;this.src='${artEngine.fallbackSvgUri}'" />
                      <span class="disc-art-play-overlay">${icon("play", 14)}</span>
                    </div>
                    <div class="disc-spot-meta">
                      <div class="disc-spot-name" title="${safeTitle}">${t.title}</div>
                      <div class="disc-spot-artist" title="${safeArtist}">${t.artist || "Unknown Artist"}</div>
                    </div>
                    <div class="disc-spot-stats">
                      <div class="disc-spot-plays">${pluralize(t.monthPlays || 0, "play")}</div>
                      <div class="disc-spot-dur">${durStr}</div>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>`
        }
      `;

      spotEl.querySelectorAll("[data-disc-play]").forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const track = list[parseInt(btn.getAttribute("data-disc-play"), 10)];
          if (track) pulsePlayer.playTrackPreview(track, this.masterState?.artMap);
        };
      });
    };

    // Default to most recent active post-baseline month
    const defaultMonth = [...months].reverse().find(m => m.totalPlays > 0 && !m.isBaseline) || [...months].reverse().find(m => m.totalPlays > 0);
    if (defaultMonth) renderSpotlight(defaultMonth);

    if (toggleEl) {
      toggleEl.querySelectorAll("[data-disc-mode]").forEach(btn => {
        btn.classList.toggle("active", btn.getAttribute("data-disc-mode") === this._discMode);
        btn.onclick = () => {
          this._discMode = btn.getAttribute("data-disc-mode");
          this.renderAudiophileEqChart(state);
        };
      });
    }

    this.charts.audiophileEq = new Chart(canvas, {
      type: "bar",
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, elements) => {
          if (elements && elements[0]) {
            const m = months[elements[0].index];
            if (m) renderSpotlight(m);
          }
        },
        plugins: {
          legend: {
            align: "end",
            labels: {
              usePointStyle: true,
              pointStyle: "circle",
              boxWidth: 7,
              boxHeight: 7,
              color: pal.labelColor,
              font: { family: "Plus Jakarta Sans, Inter, sans-serif", size: 11.5, weight: "600" }
            }
          },
          tooltip: {
            backgroundColor: pal.tooltipBg,
            titleColor: pal.tooltipTitle,
            bodyColor: pal.tooltipBody,
            borderColor: pal.tooltipBorder,
            borderWidth: 1,
            cornerRadius: 10,
            padding: 12,
            titleFont: { family: "Plus Jakarta Sans, Inter, sans-serif", size: 12.5, weight: "700" },
            bodyFont: { family: "Plus Jakarta Sans, Inter, sans-serif", size: 12, weight: "500" },
            displayColors: true,
            boxWidth: 8,
            boxHeight: 8,
            callbacks: {
              title: items => {
                const m = months[items[0]?.dataIndex];
                if (!m) return "";
                return `${formatMonthFull(m.month)}${m.isBaseline ? " · Baseline" : ""}`;
              },
              label: c => {
                const m = months[c.dataIndex];
                if (!m) return "";
                if (isTracksMode) return ` New Discoveries: ${formatNumber(m.uniqueNewCount)} unique songs`;
                if (c.dataset.label === "New Discoveries") {
                  return ` New Discoveries: ${m.newPct}% (${formatNumber(m.newPlays)} plays)`;
                }
                return ` Returning Favorites: ${m.returningPct}% (${formatNumber(m.returningPlays)} plays)`;
              },
              afterBody: items => {
                const m = months[items[0]?.dataIndex];
                return m ? [` Unique new songs: ${formatNumber(m.uniqueNewCount)}`] : [];
              }
            }
          }
        },
        scales: {
          x: {
            stacked: !isTracksMode,
            grid: { display: false },
            ticks: { color: pal.tickColor, font: { size: 10.5 }, maxRotation: 0, autoSkip: true }
          },
          y: {
            stacked: !isTracksMode,
            beginAtZero: true,
            max: isPctMode ? 100 : undefined,
            grid: { color: pal.gridColor },
            ticks: {
              color: pal.tickColor,
              font: { size: 10.5 },
              callback: v => isPctMode ? `${v}%` : formatNumber(v)
            }
          }
        }
      }
    });
  }

  /* =========================================================================
   * Interactive Modules: Artist -> Songs Explorer, Genre Donut & Milestone Banner
   * ========================================================================= */
  renderArtistExplorerModule(artists, songs, filtered) {
    const strip = document.getElementById("ln-artist-explorer-strip");
    const barsEl = document.getElementById("ln-most-streamed-bars");
    if (!strip || !barsEl) return;

    const topArtists = (artists?.leaderboard || []).slice(0, 10);
    if (!this._explorerArtist) this._explorerArtist = "ALL";

    strip.innerHTML = `<button class="explorer-artist-chip ${this._explorerArtist === "ALL" ? "active" : ""}" data-artist="ALL"><span class="explorer-all-circle">All</span><span>All</span></button>` +
      topArtists.map(a => {
        const active = this._explorerArtist === a.name ? "active" : "";
        return `<button class="explorer-artist-chip ${active}" data-artist="${encodeURIComponent(a.name)}" title="${a.name}">
          <img ${this.artistImgAttrs(a.name)} src="${artEngine.fallbackSvgUri}" alt="${a.name}" />
          <span>${a.name}</span>
        </button>`;
      }).join("");

    topArtists.forEach(a => {
      artEngine.getArtistPortrait(a.name, this.masterState.searchHistory, this.masterState.portraitMap, a.topTracks)
        .then(url => {
          const img = strip.querySelector(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`);
          if (img && url) img.src = url;
        });
    });

    strip.querySelectorAll(".explorer-artist-chip").forEach(btn => {
      btn.onclick = () => {
        const raw = btn.getAttribute("data-artist");
        this._explorerArtist = raw === "ALL" ? "ALL" : decodeURIComponent(raw);
        this.renderArtistExplorerModule(artists, songs, filtered);
      };
    });

    const pool = this._explorerArtist === "ALL"
      ? (songs?.topSongs || [])
      : (filtered?.tracks || [])
          .filter(t => t.primaryArtist === this._explorerArtist || (t.artists && t.artists.includes(this._explorerArtist)))
          .sort((a, b) => PulseAnalytics.compareRank(a.ms, b.ms, a.plays, b.plays));

    const top5 = pool.slice(0, 5);
    const usePlays = this.isPlaysRanked();
    const maxMetric = Math.max(1, ...top5.map(t => usePlays ? (t.plays || 1) : (t.ms || 1)));

    barsEl.innerHTML = top5.map(t => {
      const val = usePlays ? (t.plays || 1) : (t.ms || 1);
      const pct = Math.max(12, Math.round((val / maxMetric) * 100));
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const hrs = (t.ms / 3600000).toFixed(1);
      return `
        <div class="streamed-bar-row" data-track-id="${t.id}" title="${t.title} — ${t.artist}">
          <img class="streamed-bar-thumb" ${this.artImgAttrs(t.id)} src="${art}" alt="" />
          <div class="streamed-bar-body">
            <div class="streamed-bar-head">
              <span class="streamed-bar-title">${t.title}</span>
              <span class="streamed-bar-meta">${usePlays ? `${formatNumber(t.plays)} plays · ${hrs}h` : `${hrs}h · ${formatNumber(t.plays)} plays`}</span>
            </div>
            <div class="streamed-bar-track"><div class="streamed-bar-fill" style="width:${pct}%"></div></div>
          </div>
        </div>
      `;
    }).join("");

    barsEl.querySelectorAll(".streamed-bar-row").forEach(row => {
      const id = row.getAttribute("data-track-id");
      const track = top5.find(x => x.id === id);
      row.onclick = () => { if (track) this.openSongDeepDive(track); };
    });
  }

  renderTasteDonutModule(cultural, filtered) {
    const canvas = document.getElementById("chart-taste-donut");
    const legendEl = document.getElementById("ln-taste-legend-list");
    const drillEl = document.getElementById("ln-taste-drilldown-card");
    if (!canvas || !legendEl || !drillEl) return;

    const dist = (cultural?.culturalDistribution || []).slice(0, 5);
    if (dist.length === 0) return;
    if (!this._selectedTasteGenre || !dist.some(d => d.name === this._selectedTasteGenre)) {
      this._selectedTasteGenre = dist[0].name;
    }

    const pal = this.getThemePalette();
    if (this.charts.tasteDonut) this.charts.tasteDonut.destroy();
    if (typeof Chart !== "undefined") {
      this.charts.tasteDonut = new Chart(canvas, {
        type: "doughnut",
        data: {
          labels: dist.map(d => d.name),
          datasets: [{
            data: dist.map(d => d.percent),
            backgroundColor: pal.isMulti ? dist.map((_, i) => pal.multiPalette[i % pal.multiPalette.length]) : dist.map(d => d.color),
            borderColor: pal.borderSurface,
            borderWidth: 3,
            cutout: "68%"
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els[0]) {
              this._selectedTasteGenre = dist[els[0].index].name;
              this.renderTasteDonutModule(cultural, filtered);
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: pal.tooltipBg,
              borderColor: pal.tooltipBorder,
              titleColor: pal.tooltipTitle,
              bodyColor: pal.tooltipBody,
              borderWidth: 1,
              callbacks: { label: ctx => ` ${ctx.label}: ${ctx.parsed}%` }
            }
          }
        }
      });
    }

    legendEl.innerHTML = dist.map(d => `
      <button class="taste-legend-row ${d.name === this._selectedTasteGenre ? "active" : ""}" data-genre="${encodeURIComponent(d.name)}">
        <span class="taste-legend-left"><i style="background:${d.color};"></i><span>${d.name}</span></span>
        <span class="taste-legend-pct">${d.percent}%</span>
      </button>
    `).join("");

    legendEl.querySelectorAll(".taste-legend-row").forEach(btn => {
      btn.onclick = () => {
        this._selectedTasteGenre = decodeURIComponent(btn.getAttribute("data-genre"));
        this.renderTasteDonutModule(cultural, filtered);
      };
    });

    const genreTracks = (filtered?.tracks || []).filter(t => PulseAnalytics.classifyCulturalWorld(t, this.masterState.artMap).name === this._selectedTasteGenre);
    const genreHrs = (genreTracks.reduce((s, t) => s + (t.ms || 0), 0) / 3600000).toFixed(0);
    const top5Covers = [...genreTracks].sort((a, b) => PulseAnalytics.compareRank(a.ms, b.ms, a.plays, b.plays)).slice(0, 5);

    drillEl.innerHTML = `
      <div class="taste-drilldown-head">
        <strong>${this._selectedTasteGenre}</strong>
        <span>${formatNumber(genreHrs)} hrs across ${formatNumber(genreTracks.length)} tracks</span>
      </div>
      <div class="taste-drilldown-covers">
        ${top5Covers.map(t => `
          <img class="taste-cover-thumb" ${this.artImgAttrs(t.id)} src="${artEngine.getTrackArtworkUrl(t, this.masterState.artMap)}" title="${t.title} — ${t.artist}" data-track-id="${t.id}" alt="" />
        `).join("")}
      </div>
    `;

    drillEl.querySelectorAll(".taste-cover-thumb").forEach(img => {
      const t = top5Covers.find(x => x.id === img.getAttribute("data-track-id"));
      if (t) {
        img.onclick = () => pulsePlayer.playTrack(t, artEngine.getTrackArtworkUrl(t, this.masterState.artMap), this.masterState.artMap[t.id]?.previewUrl || null);
      }
    });
  }

  renderMilestoneBanner(topSong, kpis) {
    const el = document.getElementById("ln-milestone-banner");
    if (!el || !topSong) return;
    const art = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap, null, { size: "hd" });
    const hrs = (topSong.ms / 3600000).toFixed(1);
    const scopeText = this.masterTimeMode === "yearly" ? `in ${this.selectedYear}` : (this.masterTimeMode === "monthly" ? `in ${this.formatMonthName(this.selectedMonth)}` : "in your archive");

    el.innerHTML = `
      <img class="milestone-bg-blur" src="${art}" referrerpolicy="no-referrer" alt="" />
      <div class="milestone-scrim"></div>
      <div class="milestone-content">
        <img class="milestone-cover" ${this.artImgAttrs(topSong.id)} src="${art}" alt="" />
        <div class="milestone-text">
          <span class="milestone-kicker">MILESTONE HIGHLIGHT</span>
          <h4>${formatNumber(topSong.plays)} plays of ${topSong.title}</h4>
          <p>${hrs} hrs ${scopeText} · ${formatNumber(kpis.totalPlays)} total plays</p>
        </div>
        <button class="milestone-share-btn" id="btn-milestone-replay">
          ${icon("share", 14)} <span>Replay</span>
        </button>
      </div>
    `;
    const btn = document.getElementById("btn-milestone-replay");
    if (btn) btn.onclick = () => document.getElementById("btn-sidebar-replay")?.click();
  }

  loadDemoArchive() {
    if (!this.masterState?.isDemo && this.masterState) {
      this._savedRealMasterState = this.masterState;
    }
    this.masterState = {
      ...generateDemoArchiveState(),
      monthLedger: {},
      settings: {},
      audiophile: {}
    };

    PulseAnalytics.clearFilterCache();
    document.getElementById("initial-empty-dropzone")?.classList.add("hidden");
    document.getElementById("main-tab-content-area")?.classList.remove("hidden");
    document.getElementById("demo-mode-banner")?.classList.remove("hidden");

    this.extractDatesAndMonths();
    this.renderApplication();

    // Pre-warm top 10 demo album covers immediately for crisp pop-in-free rendering
    (this.masterState.tracks || []).slice(0, 10).forEach(t => {
      try { artEngine.getTrackArtworkUrl(t, this.masterState.artMap, null, { size: "hd" }); } catch (_) {}
    });

    this.showToast("Demo Archive Loaded", "Exploring 2025–2026 showcase archive in memory.", "success");
  }

  exitDemoArchive() {
    document.getElementById("demo-mode-banner")?.classList.add("hidden");
    if (this._savedRealMasterState) {
      this.masterState = this._savedRealMasterState;
      this._savedRealMasterState = null;
      PulseAnalytics.clearFilterCache();
      this.extractDatesAndMonths();
      this.renderApplication();
    } else {
      this.loadDatabase();
    }
  }

 /**
   * =========================================================================
   * Event Listeners & Tab Switching
   * =========================================================================
   */
 attachEventListeners() {
    // 1. Sidebar Tab Switching (Desktop) & Bottom Tab Bar (Mobile)
    const handleTabChange = targetTab => {
      this.switchAppTab(targetTab);
    };

    document.querySelectorAll(".nav-tab-btn, .mobile-tab-btn").forEach(btn => {
      btn.onclick = () => {
        const targetTab = btn.getAttribute("data-tab");
        handleTabChange(targetTab);
      };
    });

    // 1b. Inter-Tab Section Jump Buttons (Navigate from Listen Now cards directly to full detail tabs)
    document.addEventListener("click", e => {
      const jumpBtn = e.target.closest(".btn-section-jump");
      if (jumpBtn) {
        const targetTab = jumpBtn.getAttribute("data-target-tab");
        if (targetTab) {
          this.switchAppTab(targetTab);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    });

    // 2. Master Mode Switcher Buttons (Universal across all tabs)
    document.querySelectorAll("#global-master-mode-switcher .master-pill-btn, #ln-master-mode-switcher .master-pill-btn").forEach(btn => {
      btn.onclick = () => {
        const mode = btn.getAttribute("data-mode");
        this.setMasterTimeMode(mode);
      };
    });

    // 3. PWA Service Worker & Install App Prompt
    let deferredPrompt = null;
    window.addEventListener("beforeinstallprompt", e => {
      e.preventDefault();
      deferredPrompt = e;
      const installBtn = document.getElementById("btn-header-install");
      if (installBtn) {
        installBtn.classList.remove("hidden");
      }
    });

    const installBtn = document.getElementById("btn-header-install");
    if (installBtn) {
      // Unhide install button if browser or standalone mode isn't already active
      const isStandalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
      if (!isStandalone) {
        installBtn.classList.remove("hidden");
      }

      installBtn.onclick = async () => {
        if (deferredPrompt) {
          deferredPrompt.prompt();
          const { outcome } = await deferredPrompt.userChoice;
          if (outcome === "accepted") {
            installBtn.classList.add("hidden");
            this.showToast("Installed!", "BitChord Pulse is now installed on your device.", "success");
          }
          deferredPrompt = null;
        } else {
          const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
          if (isIos) {
            this.showToast("Install App on iOS", "Tap the Safari Share button, then select 'Add to Home Screen'.", "info");
          } else {
            this.showToast("Install App", "To install on Desktop or Android, use your browser's install icon or menu.", "info");
          }
        }
      };
    }

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(err => {
          console.warn("ServiceWorker registration failed:", err);
        });
      });
    }

    // 4. Heatmap View Toggle (GitHub Matrix vs. Month Calendar Cover View)
    const heatmapViewBtns = document.querySelectorAll("#heatmap-view-toggle .view-toggle-btn");
    heatmapViewBtns.forEach(btn => {
      btn.onclick = () => {
        heatmapViewBtns.forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.heatmapViewMode = btn.getAttribute("data-view");
        this.renderTabTimeRhythm();
      };
    });

    // 5. Monthly Metric Toggle in Time tab
    const toggleMonthMetricBtn = document.getElementById("btn-toggle-month-metric");
    if (toggleMonthMetricBtn) {
      toggleMonthMetricBtn.onclick = () => {
        this.monthMetric = this.monthMetric === "hours" ? "plays" : "hours";
        toggleMonthMetricBtn.textContent = `Metric: ${this.monthMetric === "hours" ? "Hours" : "Plays"}`;
        const filtered = PulseAnalytics.filterState(this.masterState, this.currentTimeframe || "all", false);
        const monthlyYearly = PulseAnalytics.computeMonthlyAndYearly(this.masterState, filtered);
        this.renderMonthlyHorizonChart(monthlyYearly);
      };
    }

    // 6. Replay Story Mode & Mobile Header Actions
    const triggerReplay = () => {
      if (this.masterState) {
        const yearLabel = (this.masterTimeMode === "yearly" && this.selectedYear) ? this.selectedYear : (this.availableYears?.[this.availableYears.length - 1] || "2026");
        // Always scope Replay consistently to the full selected year (never partial day/month/multi-year state!)
        const filtered = PulseAnalytics.filterState(this.masterState, yearLabel, null);
        replayVideo.open(this.masterState, filtered, yearLabel);
      }
    };
    const sidebarReplayBtn = document.getElementById("btn-sidebar-replay");
    if (sidebarReplayBtn) sidebarReplayBtn.onclick = triggerReplay;
    const desktopReplayBtn = document.getElementById("btn-desktop-replay");
    if (desktopReplayBtn) desktopReplayBtn.onclick = triggerReplay;
    const mobileReplayBtn = document.getElementById("btn-mobile-replay");
    if (mobileReplayBtn) mobileReplayBtn.onclick = triggerReplay;

    const mobileMoreBtn = document.getElementById("btn-mobile-more");
    if (mobileMoreBtn) {
      mobileMoreBtn.onclick = () => {
        document.getElementById("btn-sidebar-db")?.click();
      };
    }

    // Cloud & Google Drive Sync Bottom Sheet (Sign-in directly syncs, no folder management needed)
    const cloudModal = document.getElementById("cloud-sync-modal");
    const mobileSyncBtn = document.getElementById("btn-mobile-sync");
    const desktopSyncBtn = document.getElementById("btn-desktop-cloud-sync");
    const closeCloudBtn = document.getElementById("btn-close-cloud-sync");
    const loginBtn = document.getElementById("btn-gdrive-login");
    const autoSyncChk = document.getElementById("gdrive-autosync-toggle");
    const lastSyncedEl = document.getElementById("gdrive-last-synced");
    const progressEl = document.getElementById("gdrive-progress-msg");
    const syncDot = document.getElementById("mobile-sync-dot");

    const refreshCloudUI = () => {
      const cfg = gdriveSync.config || {};
      if (autoSyncChk) autoSyncChk.checked = Boolean(cfg.autoSync);
      if (loginBtn) {
        loginBtn.textContent = gdriveSync.hasValidToken() ? "Sync with Google Drive" : "Sign in with Google & Sync";
      }
      if (lastSyncedEl) {
        lastSyncedEl.textContent = cfg.lastSynced
          ? `Last synced: ${new Date(cfg.lastSynced).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`
          : "Never synced";
      }
      if (syncDot) syncDot.classList.toggle("connected", gdriveSync.isConfigured());
    };
    refreshCloudUI();

    const setCloudMsg = (msg, isError = false) => {
      if (!progressEl) return;
      progressEl.classList.remove("hidden");
      progressEl.style.color = isError ? "var(--accent-crimson)" : "#2DD4BF";
      progressEl.textContent = msg;
    };

    const runDriveSync = async () => {
      try {
        if (loginBtn) loginBtn.disabled = true;
        setCloudMsg("Signing in to Google Drive...");
        await gdriveSync.syncFolder({
          onProgress: msg => setCloudMsg(msg),
          isLocalEmpty: !this.masterState?.tracks?.length,
          localWatermark: this.masterState?.watermark || "",
          getMasterSnapshot: async () => {
            if (!this.masterState?.tracks?.length) return null;
            return JSON.parse(await pulseDB.exportMasterBackup());
          },
          onRestoreMaster: async (json, fileName) => {
            await pulseDB.restoreMasterSnapshot(json, fileName);
            PulseAnalytics._filterCache?.clear();
            this.masterState = await pulseDB.getMasterState();
            this.renderApplication();
            this.showToast("Drive Sync Complete", `Restored authoritative copy from ${fileName}`, "success");
          },
          onMergeJson: async (json, fileName) => {
            const blob = new Blob([JSON.stringify(json)], { type: "application/json" });
            const file = new File([blob], fileName, { type: "application/json" });
            await this.handleFileIngest(file);
          }
        });
        refreshCloudUI();
      } catch (err) {
        setCloudMsg(err?.message || "Sync failed", true);
      } finally {
        if (loginBtn) loginBtn.disabled = false;
      }
    };

    const openCloudSheet = () => {
      if (progressEl) { progressEl.classList.add("hidden"); progressEl.textContent = ""; }
      refreshCloudUI();
      cloudModal?.classList.remove("hidden");
    };
    if (mobileSyncBtn) mobileSyncBtn.onclick = openCloudSheet;
    if (desktopSyncBtn) desktopSyncBtn.onclick = openCloudSheet;
    if (loginBtn) loginBtn.onclick = runDriveSync;
    if (closeCloudBtn && cloudModal) closeCloudBtn.onclick = () => cloudModal.classList.add("hidden");
    cloudModal?.addEventListener("click", e => {
      if (e.target === cloudModal) cloudModal.classList.add("hidden");
    });

    autoSyncChk?.addEventListener("change", () => {
      gdriveSync.saveConfig({ autoSync: Boolean(autoSyncChk.checked) });
    });
    document.getElementById("btn-sheet-upload-local")?.addEventListener("click", () => {
      document.getElementById("global-file-input")?.click();
    });
    document.getElementById("btn-sheet-open-db")?.addEventListener("click", () => {
      cloudModal?.classList.add("hidden");
      document.getElementById("btn-sidebar-db")?.click();
    });

    // Shared Hierarchical Calendar Picker (Custom Range & Daily)
    const calTrigger = document.getElementById("custom-range-trigger");
    const dayCalBtn = document.getElementById("global-day-cal-btn");
    const monthCalBtn = document.getElementById("global-month-cal-btn");
    const calPopover = document.getElementById("custom-range-popover");
    const calMonthBtn = document.getElementById("custom-cal-month-label");
    const calPrev = document.getElementById("custom-cal-prev");
    const calNext = document.getElementById("custom-cal-next");

    const openUnifiedCal = (mode, anchorIso) => {
      if (!calPopover) return;
      this._calMode = mode;
      this._calLevel = mode === "month" ? "months" : "days";
      this._pendingRangeStart = null;
      if (anchorIso) {
        const dt = new Date(anchorIso + "T00:00:00");
        if (!isNaN(dt.getTime())) {
          this._calViewYear = dt.getFullYear();
          this._calViewMonth = dt.getMonth();
        }
      }
      calPopover.classList.remove("hidden");
      this.renderCustomRangeCalendar();
    };

    calTrigger?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!calPopover) return;
      if (!calPopover.classList.contains("hidden") && this._calMode === "range") {
        calPopover.classList.add("hidden");
        calTrigger.setAttribute("aria-expanded", "false");
      } else {
        openUnifiedCal("range", this.customRangeEnd);
        calTrigger.setAttribute("aria-expanded", "true");
      }
    });
    dayCalBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      openUnifiedCal("single", this.selectedDayDate || this.availableDays?.[this.availableDays.length - 1]);
    });
    monthCalBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const anchorYm = this.selectedMonth && /^\d{4}-\d{2}$/.test(this.selectedMonth)
        ? this.selectedMonth
        : (this.availableMonths?.[this.availableMonths.length - 1] || "2026-12");
      openUnifiedCal("month", `${anchorYm}-01`);
    });
    calMonthBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (this._calMode === "month") {
        this._calLevel = this._calLevel === "months" ? "years" : "months";
      } else {
        this._calLevel = this._calLevel === "days" ? "months" : (this._calLevel === "months" ? "years" : "days");
      }
      this.renderCustomRangeCalendar();
    });
    calPrev?.addEventListener("click", (e) => {
      e.stopPropagation();
      let y = this._calViewYear ?? new Date().getFullYear();
      let m = this._calViewMonth ?? new Date().getMonth();
      if (this._calLevel === "years") y -= 12;
      else if (this._calLevel === "months") y -= 1;
      else { m -= 1; if (m < 0) { m = 11; y -= 1; } }
      this._calViewYear = y;
      this._calViewMonth = m;
      this.renderCustomRangeCalendar();
    });
    calNext?.addEventListener("click", (e) => {
      e.stopPropagation();
      let y = this._calViewYear ?? new Date().getFullYear();
      let m = this._calViewMonth ?? new Date().getMonth();
      if (this._calLevel === "years") y += 12;
      else if (this._calLevel === "months") y += 1;
      else { m += 1; if (m > 11) { m = 0; y += 1; } }
      this._calViewYear = y;
      this._calViewMonth = m;
      this.renderCustomRangeCalendar();
    });
    document.addEventListener("click", (e) => {
      if (calPopover && !calPopover.classList.contains("hidden")) {
        if (!calPopover.contains(e.target) && !calTrigger?.contains(e.target) && !dayCalBtn?.contains(e.target) && !monthCalBtn?.contains(e.target)) {
          calPopover.classList.add("hidden");
          calTrigger?.setAttribute("aria-expanded", "false");
          this._pendingRangeStart = null;
        }
      }
    });

    const exploreDemoBtn = document.getElementById("btn-explore-demo");
    if (exploreDemoBtn) {
      exploreDemoBtn.onclick = () => this.loadDemoArchive();
    }

    // Unified Multi-Source Importer (YT Music | Spotify | Apple Music)
    const ytmModal = document.getElementById("ytmusic-import-modal");
    const ytmSheet = document.getElementById("ytm-import-sheet");
    const ytmCloseBtn = document.getElementById("btn-close-ytm-modal");
    const ytmDropzone = document.getElementById("ytm-dropzone");
    const ytmFileInput = document.getElementById("ytm-file-input");
    const ytmFiltersRow = document.getElementById("ytm-filters-row");
    const ytmStrictChk = document.getElementById("ytm-opt-strict");
    const ytmMvChk = document.getElementById("ytm-opt-mv");
    const ytmErrBox = document.getElementById("ytm-error-box");
    const ytmProgWrap = document.getElementById("ytm-progress-wrap");
    const ytmProgFill = document.getElementById("ytm-progress-fill");
    const ytmProgPct = document.getElementById("ytm-progress-pct");
    const ytmProgLbl = document.getElementById("ytm-progress-label");
    const ytmAuditCard = document.getElementById("ytm-audit-card");
    const ytmConfirmBtn = document.getElementById("ytm-btn-confirm");
    const ytmCancelBtn = document.getElementById("ytm-btn-cancel");

    const SOURCE_PROFILES = {
      ytmusic: {
        themeCls: "",
        title: "Import from YouTube Music",
        sub: "Client-side converter for Google Takeout watch history",
        guideHeading: "How to Export from Google Takeout",
        portalLabel: "Open Google Takeout",
        portalUrl: "https://takeout.google.com/",
        accept: ".json,.html,.htm,application/json,text/html",
        multiple: false,
        dropTitle: "Drop <code>watch-history.json</code> here or tap to browse",
        dropSub: "Supports JSON &amp; HTML exports up to 60MB+",
        iconSvg: `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#FF0000"/><circle cx="12" cy="12" r="6.4" fill="none" stroke="#FFFFFF" stroke-width="1.3"/><polygon points="10.2,8.8 16.2,12 10.2,15.2" fill="#FFFFFF"/></svg>`,
        steps: [
          `<strong>Open Google Takeout:</strong> Sign in at <code>takeout.google.com</code> with your YT Music account.`,
          `<strong>Select YouTube Only:</strong> Click <strong>Deselect all</strong>, scroll down, and check <strong>YouTube and YouTube Music</strong>.`,
          `<strong>Select History Only:</strong> Click <strong>All YouTube data included</strong> → <strong>Deselect all</strong> → check only <strong>history</strong>.`,
          `<strong>Switch Format to JSON:</strong> Click <strong>Multiple formats</strong> → <strong>History</strong> → change HTML to <strong>JSON</strong> → <strong>OK</strong>.`,
          `<strong>Create &amp; Download:</strong> Click <strong>Next step</strong> → <strong>Create export</strong>, download the archive, and unzip it.`,
          `<strong>Upload Below:</strong> Open <code>Takeout / YouTube and YouTube Music / history /</code> and select <code>watch-history.json</code>.`
        ]
      },
      spotify: {
        themeCls: "theme-spotify",
        title: "Import from Spotify",
        sub: "Client-side converter for Spotify Account Data &amp; Extended History",
        guideHeading: "How to Export from Spotify Privacy",
        portalLabel: "Open Spotify Privacy",
        portalUrl: "https://www.spotify.com/account/privacy/",
        accept: ".json,application/json",
        multiple: true,
        dropTitle: "Drop <code>StreamingHistory_music_*.json</code> or <code>Streaming_History_Audio_*.json</code>",
        dropSub: "Supports selecting multiple JSON files at once · strips podcasts automatically",
        iconSvg: `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1DB954"/><path d="M6.8 9.6c3.4-1 7.6-.8 10.7.7M7.6 12.7c2.8-.8 6.2-.6 8.8.6M8.4 15.6c2.2-.6 4.9-.5 7 .5" fill="none" stroke="#0B0B0E" stroke-width="1.8" stroke-linecap="round"/></svg>`,
        steps: [
          `<strong>Open Spotify Privacy:</strong> Visit <code>spotify.com/account/privacy</code> and sign in.`,
          `<strong>Choose Data Package:</strong> Request <strong>Account data</strong> (last 1 year, fast) or <strong>Extended streaming history</strong> (lifetime).`,
          `<strong>Confirm Email:</strong> Open Spotify's confirmation email and click <strong>Confirm request</strong>.`,
          `<strong>Download &amp; Unzip:</strong> When ready, download <code>my_spotify_data.zip</code> and extract the folder.`,
          `<strong>Locate History JSON:</strong> Find <code>StreamingHistory_music_0.json</code> (or <code>Streaming_History_Audio_*.json</code>).`,
          `<strong>Upload Below:</strong> Select one or multiple music JSON files here (podcasts are filtered out automatically).`
        ]
      },
      apple: {
        themeCls: "theme-apple",
        title: "Import from Apple Music",
        sub: "Client-side converter for your full Apple Music Activity folder",
        guideHeading: "How to Export from Apple Privacy",
        portalLabel: "Open Apple Privacy",
        portalUrl: "https://privacy.apple.com/",
        accept: ".csv,.json,text/csv,application/json",
        multiple: true,
        isFolder: true,
        dropTitle: "Click to select your <code>Apple Music Activity</code> folder",
        dropSub: "Imports Play Activity, Daily History & Library Tracks together locally",
        iconSvg: `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="6" fill="#FA243C"/><path d="M9.5 16.5V8.6l7.5-1.5v7.9" fill="none" stroke="#FFFFFF" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7.8" cy="16.5" r="2" fill="#FFFFFF"/><circle cx="15.3" cy="15" r="2" fill="#FFFFFF"/></svg>`,
        steps: [
          `<strong>Open Apple Privacy:</strong> Go to <code>privacy.apple.com</code> and sign in with your Apple Account.`,
          `<strong>Request Copy:</strong> Select <strong>Request a copy of your data</strong>.`,
          `<strong>Check Media Services:</strong> Select <strong>Apple Media Services information</strong> and click <strong>Continue</strong>.`,
          `<strong>Download &amp; Unzip:</strong> When Apple emails you, download and unzip <code>Apple_Media_Services.zip</code>.`,
          `<strong>Select the Full Folder Below:</strong> Pick the entire <code>Apple Music Activity</code> folder (or <code>Apple_Media_Services</code>) so play logs, daily history, and library metadata are all read together.`
        ]
      }
    };

    let activeSource = "ytmusic";
    let activeFiles = null;
    let activeImportResult = null;

    const resetImportModal = () => {
      activeFiles = null;
      activeImportResult = null;
      ytmErrBox?.classList.add("hidden");
      ytmProgWrap?.classList.add("hidden");
      ytmAuditCard?.classList.add("hidden");
      if (ytmFileInput) ytmFileInput.value = "";
    };

    const openSourceModal = (sourceKey = "ytmusic") => {
      const prof = SOURCE_PROFILES[sourceKey] || SOURCE_PROFILES.ytmusic;
      activeSource = sourceKey;
      cloudModal?.classList.add("hidden");
      resetImportModal();

      if (ytmSheet) {
        ytmSheet.classList.remove("theme-spotify", "theme-apple");
        if (prof.themeCls) ytmSheet.classList.add(prof.themeCls);
      }
      const iconEl = document.getElementById("ytm-modal-icon");
      if (iconEl) iconEl.innerHTML = prof.iconSvg;
      const titleEl = document.getElementById("ytm-modal-title");
      if (titleEl) titleEl.textContent = prof.title;
      const subEl = document.getElementById("ytm-modal-sub");
      if (subEl) subEl.innerHTML = prof.sub;
      const gHead = document.getElementById("ytm-guide-heading");
      if (gHead) gHead.textContent = prof.guideHeading;
      const pLink = document.getElementById("ytm-portal-link");
      if (pLink) pLink.href = prof.portalUrl;
      const pLbl = document.getElementById("ytm-portal-label");
      if (pLbl) pLbl.textContent = prof.portalLabel;
      const stepsEl = document.getElementById("ytm-steps-list");
      if (stepsEl) {
        stepsEl.innerHTML = prof.steps.map((txt, idx) =>
          `<li><span class="ytm-step-num">${idx + 1}</span><div>${txt}</div></li>`
        ).join("");
      }
      ytmFiltersRow?.classList.toggle("hidden", sourceKey !== "ytmusic");
      if (ytmFileInput) {
        ytmFileInput.accept = prof.accept;
        ytmFileInput.multiple = Boolean(prof.multiple);
      }
      const dTitle = document.getElementById("ytm-drop-title");
      if (dTitle) dTitle.innerHTML = prof.dropTitle;
      const dSub = document.getElementById("ytm-drop-sub");
      if (dSub) dSub.innerHTML = prof.dropSub;

      ytmModal?.classList.remove("hidden");
    };

    const closeYtmModal = () => {
      ytmModal?.classList.add("hidden");
      resetImportModal();
    };

    document.getElementById("btn-sheet-ytm-import")?.addEventListener("click", () => openSourceModal("ytmusic"));
    document.getElementById("btn-welcome-ytm")?.addEventListener("click", () => openSourceModal("ytmusic"));
    document.getElementById("btn-sheet-spotify-import")?.addEventListener("click", () => openSourceModal("spotify"));
    document.getElementById("btn-welcome-spotify")?.addEventListener("click", () => openSourceModal("spotify"));
    document.getElementById("btn-sheet-apple-import")?.addEventListener("click", () => openSourceModal("apple"));
    document.getElementById("btn-welcome-apple")?.addEventListener("click", () => openSourceModal("apple"));

    ytmCloseBtn?.addEventListener("click", closeYtmModal);
    ytmCancelBtn?.addEventListener("click", closeYtmModal);
    ytmModal?.addEventListener("click", e => {
      if (e.target === ytmModal) closeYtmModal();
    });

    const runSourceParse = async (fileList) => {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return;
      activeFiles = files;
      activeImportResult = null;
      ytmErrBox?.classList.add("hidden");
      ytmAuditCard?.classList.add("hidden");
      ytmProgWrap?.classList.remove("hidden");
      if (ytmProgFill) ytmProgFill.style.width = "4%";
      if (ytmProgPct) ytmProgPct.textContent = "0%";
      if (ytmProgLbl) ytmProgLbl.textContent = `Scanning ${files[0].name}${files.length > 1 ? ` (+${files.length - 1} files)` : ""}…`;

      const onProg = ({ pct }) => {
        if (ytmProgFill) ytmProgFill.style.width = `${Math.max(4, pct)}%`;
        if (ytmProgPct) ytmProgPct.textContent = `${pct}%`;
      };

      try {
        let res;
        if (activeSource === "spotify") {
          res = await parseAndConvertSpotifyExport(files, { fileName: files[0].name }, onProg);
        } else if (activeSource === "apple") {
          res = await parseAndConvertAppleMusicFolder(files, {}, onProg);
        } else {
          res = await parseAndConvertYouTubeTakeout(
            files[0],
            {
              strictMusicOnly: ytmStrictChk ? ytmStrictChk.checked : true,
              includeMusicVideos: ytmMvChk ? ytmMvChk.checked : false,
              artMap: this.masterState?.artMap || {},
              fileName: files[0].name
            },
            onProg
          );
          res.source = "YouTube Music";
        }

        activeImportResult = res;
        ytmProgWrap?.classList.add("hidden");

        document.getElementById("ytm-stat-scanned").textContent = formatNumber(res.totalRaw);
        document.getElementById("ytm-stat-filtered").textContent = formatNumber(res.filteredOutCount);
        document.getElementById("ytm-stat-ready").textContent = formatNumber(res.validPlaysCount);
        document.getElementById("ytm-audit-summary-line").textContent =
          `${pluralize(res.validPlaysCount, "play")} · ${pluralize(res.uniqueSongsCount, "unique song")} · ${res.dateRangeLabel}`;

        const prevList = document.getElementById("ytm-preview-list");
        if (prevList) {
          if (res.topPreviewTracks.length === 0) {
            prevList.innerHTML = `<div style="font-size:12px; color:rgba(255,255,255,0.55); padding:6px 0;">No music plays matched. Double-check the uploaded file format.</div>`;
          } else {
            prevList.innerHTML = res.topPreviewTracks.map(tr => `
              <div class="ytm-preview-row">
                <img class="ytm-preview-art" src="${tr.art}" alt="" onerror="this.onerror=null;this.src='${artEngine.fallbackSvgUri}'" />
                <div class="ytm-preview-meta">
                  <div class="ytm-preview-title" title="${String(tr.title || "").replace(/"/g, "&quot;")}">${tr.title}</div>
                  <div class="ytm-preview-artist">${tr.artist}</div>
                </div>
                <span class="ytm-preview-plays">${pluralize(tr.plays, "play")}</span>
              </div>
            `).join("");
          }
        }

        if (ytmConfirmBtn) {
          ytmConfirmBtn.disabled = res.validPlaysCount === 0;
          ytmConfirmBtn.style.opacity = res.validPlaysCount === 0 ? "0.45" : "1";
          ytmConfirmBtn.textContent = `Import ${formatNumber(res.validPlaysCount)} Music Plays into MuStats`;
        }
        ytmAuditCard?.classList.remove("hidden");
      } catch (err) {
        ytmProgWrap?.classList.add("hidden");
        if (ytmErrBox) {
          ytmErrBox.textContent = err?.message || "Failed to parse export file.";
          ytmErrBox.classList.remove("hidden");
        }
      }
    };

    const appleFolderInput = document.getElementById("apple-folder-input");
    const triggerSourcePicker = () => {
      if (activeSource === "apple" && appleFolderInput) {
        appleFolderInput.value = "";
        appleFolderInput.click();
      } else {
        ytmFileInput?.click();
      }
    };

    if (ytmDropzone && ytmFileInput) {
      ytmDropzone.addEventListener("click", triggerSourcePicker);
      ytmDropzone.addEventListener("keydown", e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); triggerSourcePicker(); }
      });
      ytmDropzone.addEventListener("dragover", e => { e.preventDefault(); ytmDropzone.classList.add("drag-hover"); });
      ytmDropzone.addEventListener("dragleave", () => ytmDropzone.classList.remove("drag-hover"));
      ytmDropzone.addEventListener("drop", e => {
        e.preventDefault();
        e.stopPropagation();
        ytmDropzone.classList.remove("drag-hover");
        if (e.dataTransfer?.files?.length) runSourceParse(e.dataTransfer.files);
      });
      ytmFileInput.addEventListener("change", e => {
        if (e.target.files?.length) runSourceParse(e.target.files);
      });
      appleFolderInput?.addEventListener("change", e => {
        if (e.target.files?.length) runSourceParse(e.target.files);
      });
    }

    [ytmStrictChk, ytmMvChk].forEach(chk => {
      chk?.addEventListener("change", () => {
        if (activeFiles && activeSource === "ytmusic") runSourceParse(activeFiles);
      });
    });

    ytmConfirmBtn?.addEventListener("click", async () => {
      if (!activeImportResult || activeImportResult.validPlaysCount === 0) return;
      ytmConfirmBtn.disabled = true;
      ytmConfirmBtn.textContent = "Merging into IndexedDB…";
      try {
        PulseAnalytics._filterCache?.clear();
        const diff = activeImportResult.bitchordBackup
          ? await pulseDB.syncBackup(activeImportResult.bitchordBackup, activeImportResult.sourceFileName)
          : await pulseDB.syncExternalMusicImport(activeImportResult);
        closeYtmModal();
        await this.loadDatabase();
        this.triggerSyncCelebration(diff);
        if (gdriveSync.isConfigured() && gdriveSync.hasValidToken() && this.masterState) {
          pulseDB.exportMasterBackup().then(raw => gdriveSync.pushMasterCopy(JSON.parse(raw))).catch(() => {});
        }
      } catch (err) {
        ytmConfirmBtn.disabled = false;
        ytmConfirmBtn.textContent = `Import ${formatNumber(activeImportResult.validPlaysCount)} Music Plays into MuStats`;
        if (ytmErrBox) {
          ytmErrBox.textContent = err?.message || "Import failed.";
          ytmErrBox.classList.remove("hidden");
        }
      }
    });

    // 7. Update Backup buttons
    const fileInput = document.getElementById("global-file-input");
    const updateBtns = [
      document.getElementById("btn-header-update"),
      document.getElementById("btn-sidebar-update")
    ];

    updateBtns.forEach(btn => {
      if (btn && fileInput) btn.onclick = () => fileInput.click();
    });

    if (fileInput) {
      fileInput.onchange = async e => {
        if (e.target.files && e.target.files.length > 0) {
          await this.handleFileIngest(e.target.files[0]);
          fileInput.value = "";
        }
      };
    }

    // 8. Drag & Drop
    const dropzoneCard = document.getElementById("initial-empty-dropzone");
    window.addEventListener("dragover", e => {
      e.preventDefault();
      if (dropzoneCard && !dropzoneCard.classList.contains("hidden")) {
        dropzoneCard.classList.add("drag-hover");
      }
    });
    window.addEventListener("dragleave", e => {
      if (dropzoneCard && (!e.relatedTarget || e.relatedTarget === document.documentElement)) {
        dropzoneCard.classList.remove("drag-hover");
      }
    });
    window.addEventListener("drop", async e => {
      e.preventDefault();
      if (dropzoneCard) dropzoneCard.classList.remove("drag-hover");
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        await this.handleFileIngest(e.dataTransfer.files[0]);
      }
    });
    if (dropzoneCard) {
      dropzoneCard.onclick = e => {
        if (!e.target.closest("button") && fileInput) {
          fileInput.click();
        }
      };
    }

    // 10. Drawer close & Keyboard Navigation (Left/Right arrows step time)
    window.addEventListener("keydown", e => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft") {
        if (this.masterTimeMode === "daily") this.stepDay(-1);
        else if (this.masterTimeMode === "weekly") this.stepWeek(-1);
        else if (this.masterTimeMode === "monthly") this.rollMonthly(-1);
      } else if (e.key === "ArrowRight") {
        if (this.masterTimeMode === "daily") this.stepDay(1);
        else if (this.masterTimeMode === "weekly") this.stepWeek(1);
        else if (this.masterTimeMode === "monthly") this.rollMonthly(1);
      }
    });

    const drawerCloseBtn = document.getElementById("drawer-artist-close");
    if (drawerCloseBtn) {
      drawerCloseBtn.onclick = () => {
        document.getElementById("artist-slide-drawer")?.classList.add("hidden");
      };
    }

    // 11. Database Manager Modal
    const dbBtn = document.getElementById("btn-sidebar-db");
    const dbModal = document.getElementById("database-manager-modal");
    if (dbBtn && dbModal) {
      dbBtn.onclick = () => {
        this.renderDatabaseHistory();
        dbModal.classList.remove("hidden");
      };
    }

    // 12. Modal close triggers
    document.querySelectorAll(".modal-close-trigger").forEach(btn => {
      btn.onclick = () => {
        btn.closest(".modal-overlay")?.classList.add("hidden");
      };
    });

    // Export Master JSON
    const exportBtn = document.getElementById("btn-export-master-json");
    if (exportBtn) {
      exportBtn.onclick = async () => {
        const jsonStr = await pulseDB.exportMasterBackup();
        const blob = new Blob([jsonStr], { type: "application/json" });
        const link = document.createElement("a");
        link.download = `bitchord-master-backup-${new Date().toISOString().split("T")[0]}.json`;
        link.href = URL.createObjectURL(blob);
        link.click();
      };
    }

    // Reset DB
    const resetBtn = document.getElementById("btn-reset-database");
    if (resetBtn) {
      resetBtn.onclick = async () => {
        if (confirm("Reset and clear all MuStats records?")) {
          await pulseDB.resetDatabase();
          location.reload();
        }
      };
    }

    // 13. Profile, Theme & Data Settings Modal
    this.initSettingsModal();
 }

 initSettingsModal() {
    const modal = document.getElementById("settings-modal");
    const closeBtn = document.getElementById("btn-close-settings");
    const doneBtn = document.getElementById("btn-settings-done");
    const resetBtn = document.getElementById("btn-settings-reset");

    const openTriggers = [
      document.getElementById("btn-sidebar-settings"),
      document.getElementById("btn-desktop-settings"),
      document.getElementById("btn-mobile-settings")
    ].filter(Boolean);

    const tabBtns = document.querySelectorAll("#settings-tabs-bar .settings-tab-btn");
    const panels = {
      profile: document.getElementById("settings-panel-profile"),
      theme: document.getElementById("settings-panel-theme"),
      data: document.getElementById("settings-panel-data")
    };

    const nameIn = document.getElementById("set-profile-name");
    const ageIn = document.getElementById("set-profile-age");
    const genreIn = document.getElementById("set-profile-genre");
    const bioIn = document.getElementById("set-profile-bio");
    const prevAvatar = document.getElementById("set-preview-avatar");
    const prevName = document.getElementById("set-preview-name");
    const prevMeta = document.getElementById("set-preview-meta");

    const modeBtns = document.querySelectorAll("#settings-panel-theme [data-theme-mode]");
    const swatchBtns = document.querySelectorAll("#settings-swatch-grid [data-accent-id]");
    const customColorIn = document.getElementById("set-theme-custom-color");
    const customPreview = document.getElementById("set-custom-swatch-preview");
    const accentLbl = document.getElementById("set-accent-active-label");

    const rankBtns = document.querySelectorAll("#settings-panel-data [data-rank-by]");
    const creditBtns = document.querySelectorAll("#settings-panel-data [data-credit-mode]");
    const chk24h = document.getElementById("set-data-24h");
    const chkMerge = document.getElementById("set-data-merge");
    const chkPartials = document.getElementById("set-data-exclude-partials");
    const chkReduced = document.getElementById("set-data-reduced-motion");

    const switchSettingsTab = (tabKey) => {
      tabBtns.forEach(b => b.classList.toggle("active", b.getAttribute("data-settings-tab") === tabKey));
      Object.entries(panels).forEach(([k, el]) => {
        if (!el) return;
        el.classList.toggle("hidden", k !== tabKey);
        el.classList.toggle("active", k === tabKey);
      });
    };

    const syncModalFields = () => {
      const s = settingsManager.get();
      const p = s.profile || {};
      const t = s.theme || {};
      const d = s.data || {};

      if (nameIn) nameIn.value = p.name || "";
      if (ageIn) ageIn.value = p.age || "";
      if (genreIn) genreIn.value = p.favoriteGenre || "";
      if (bioIn) bioIn.value = p.bio || "";

      const cleanName = (p.name || "").trim();
      if (prevAvatar) prevAvatar.textContent = cleanName ? cleanName.slice(0, 1).toUpperCase() : "M";
      if (prevName) prevName.textContent = cleanName || "MuStats Listener";
      if (prevMeta) {
        const metaParts = [];
        if (p.age) metaParts.push(`Age ${p.age}`);
        if (p.favoriteGenre) metaParts.push(p.favoriteGenre);
        if (p.bio) metaParts.push(p.bio);
        prevMeta.textContent = metaParts.length ? metaParts.join(" · ") : "Personalize your observatory & Replay story";
      }

      modeBtns.forEach(b => b.classList.toggle("active", b.getAttribute("data-theme-mode") === (t.mode || "dark")));
      swatchBtns.forEach(b => b.classList.toggle("active", b.getAttribute("data-accent-id") === (t.accent || "crimson")));
      if (customColorIn && t.customColor) customColorIn.value = t.customColor;
      if (customPreview && t.customColor) customPreview.style.background = t.customColor;
      if (accentLbl) {
        const found = ACCENT_PRESETS.find(a => a.id === t.accent);
        accentLbl.textContent = found ? found.label : "Custom Color";
      }

      rankBtns.forEach(b => b.classList.toggle("active", b.getAttribute("data-rank-by") === (d.rankBy || "hours")));
      creditBtns.forEach(b => b.classList.toggle("active", b.getAttribute("data-credit-mode") === (d.creditMode || "primary")));
      if (chk24h) chk24h.checked = d.timeFormat === "24h";
      if (chkMerge) chkMerge.checked = Boolean(d.mergeDuplicates);
      if (chkPartials) chkPartials.checked = Boolean(d.excludePartials);
      if (chkReduced) chkReduced.checked = Boolean(d.reducedMotion);
    };

    const applyAndRerender = (syncSortControls = false) => {
      this.syncAnalyticsPreferences();
      this.syncProfileUI();
      if (syncSortControls) {
        const isPlays = this.isPlaysRanked();
        this.monthMetric = isPlays ? "plays" : "hours";
        this.librarySortBy = isPlays ? "plays-desc" : "hours-desc";
        const metricBtn = document.getElementById("btn-toggle-month-metric");
        if (metricBtn) metricBtn.textContent = `Metric: ${isPlays ? "Plays" : "Hours"}`;
        const sortLbl = document.getElementById("sort-selected-label");
        if (sortLbl) sortLbl.textContent = isPlays ? "Play Count (High → Low)" : "Most Listened (Hours)";
      }
      if (this.masterState && this.masterState.tracks?.length > 0) {
        this.renderApplication();
      }
    };

    let hasPendingRerender = false;
    let hasPendingSortSync = false;

    const markPending = (syncSort = false) => {
      hasPendingRerender = true;
      if (syncSort) hasPendingSortSync = true;
      if (doneBtn) doneBtn.textContent = "Save & Apply";
    };

    const showApplyingOverlay = (visible) => {
      let ov = document.getElementById("settings-applying-overlay");
      if (!ov && visible) {
        ov = document.createElement("div");
        ov.id = "settings-applying-overlay";
        ov.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:rgba(9,9,11,0.72);backdrop-filter:blur(10px);color:#fff;font-family:inherit;font-size:14px;font-weight:600;";
        ov.innerHTML = `<div style="width:28px;height:28px;border:3px solid rgba(255,255,255,0.2);border-top-color:var(--accent-crimson);border-radius:50%;animation:rvSpin 0.7s linear infinite;"></div><span>Applying settings…</span>`;
        document.body.appendChild(ov);
      }
      if (ov) ov.style.display = visible ? "flex" : "none";
    };

    const commitAndClose = () => {
      modal?.classList.add("hidden");
      if (!hasPendingRerender) return;
      const doSortSync = hasPendingSortSync;
      hasPendingRerender = false;
      hasPendingSortSync = false;
      if (doneBtn) doneBtn.textContent = "Done";
      if (!this.masterState || !this.masterState.tracks?.length) {
        this.syncAnalyticsPreferences();
        this.syncProfileUI();
        return;
      }
      showApplyingOverlay(true);
      requestAnimationFrame(() => {
        setTimeout(() => {
          try {
            applyAndRerender(doSortSync);
          } finally {
            showApplyingOverlay(false);
          }
        }, 16);
      });
    };

    openTriggers.forEach(btn => {
      btn.addEventListener("click", () => {
        hasPendingRerender = false;
        hasPendingSortSync = false;
        if (doneBtn) doneBtn.textContent = "Done";
        syncModalFields();
        switchSettingsTab("profile");
        modal?.classList.remove("hidden");
      });
    });

    closeBtn?.addEventListener("click", commitAndClose);
    doneBtn?.addEventListener("click", commitAndClose);
    modal?.addEventListener("click", e => {
      if (e.target === modal) commitAndClose();
    });

    tabBtns.forEach(btn => {
      btn.addEventListener("click", () => switchSettingsTab(btn.getAttribute("data-settings-tab")));
    });

    // Profile live updates
    const handleProfileInput = () => {
      settingsManager.update({
        profile: {
          name: nameIn ? nameIn.value.slice(0, 40) : "",
          age: ageIn ? ageIn.value.slice(0, 3) : "",
          favoriteGenre: genreIn ? genreIn.value.slice(0, 60) : "",
          bio: bioIn ? bioIn.value.slice(0, 100) : ""
        }
      });
      syncModalFields();
      this.syncProfileUI();
    };
    [nameIn, ageIn, genreIn, bioIn].forEach(el => el?.addEventListener("input", handleProfileInput));

    // Theme mode (Dark / Light) — instant CSS preview, defer heavy chart re-render until Save
    modeBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        settingsManager.update({ theme: { mode: btn.getAttribute("data-theme-mode") } });
        settingsManager.applyToDOM();
        syncModalFields();
        markPending(false);
      });
    });

    // Theme accent swatches + Custom + Multicolored
    swatchBtns.forEach(btn => {
      btn.addEventListener("click", (e) => {
        const id = btn.getAttribute("data-accent-id");
        if (id === "custom" && e.target !== customColorIn) {
          customColorIn?.click();
        }
        settingsManager.update({ theme: { accent: id } });
        settingsManager.applyToDOM();
        syncModalFields();
        markPending(false);
      });
    });

    customColorIn?.addEventListener("input", () => {
      settingsManager.update({ theme: { accent: "custom", customColor: customColorIn.value } });
      settingsManager.applyToDOM();
      syncModalFields();
      markPending(false);
    });

    // Data & Ranking Preferences (deferred until Save & Apply)
    rankBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        settingsManager.update({ data: { rankBy: btn.getAttribute("data-rank-by") } });
        syncModalFields();
        markPending(true);
      });
    });

    creditBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        settingsManager.update({ data: { creditMode: btn.getAttribute("data-credit-mode") } });
        syncModalFields();
        markPending(false);
      });
    });

    chk24h?.addEventListener("change", () => {
      settingsManager.update({ data: { timeFormat: chk24h.checked ? "24h" : "12h" } });
      markPending(false);
    });

    chkMerge?.addEventListener("change", () => {
      settingsManager.update({ data: { mergeDuplicates: Boolean(chkMerge.checked) } });
      markPending(false);
    });

    chkPartials?.addEventListener("change", () => {
      settingsManager.update({ data: { excludePartials: Boolean(chkPartials.checked) } });
      markPending(false);
    });

    chkReduced?.addEventListener("change", () => {
      settingsManager.update({ data: { reducedMotion: Boolean(chkReduced.checked) } });
      settingsManager.applyToDOM();
      markPending(false);
    });

    resetBtn?.addEventListener("click", () => {
      settingsManager.reset();
      settingsManager.applyToDOM();
      syncModalFields();
      markPending(true);
      this.showToast("Settings Reset", "Press Save & Apply to refresh charts", "info");
    });

    syncModalFields();
 }

 switchAppTab(targetTab) {
    if (targetTab === this.currentTab) return;

    // Toggle universal master time nav (hidden on time-rhythm, visible on others)
    const masterNav = document.getElementById("universal-master-time-nav");
    if (masterNav) {
      masterNav.classList.toggle("hidden", targetTab === "time-rhythm");
    }

    if (this.currentTab === "artists" && targetTab !== "artists") {
      if (this.constellationAnimId) {
        cancelAnimationFrame(this.constellationAnimId);
        this.constellationAnimId = null;
      }
    }

    document.querySelectorAll(".nav-tab-btn, .mobile-tab-btn").forEach(btn => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === targetTab);
    });

    document.querySelectorAll(".app-tab-panel").forEach(p => p.classList.remove("active"));
    const targetPanel = document.getElementById(`tab-${targetTab}`);
    if (targetPanel) targetPanel.classList.add("active");

    this.currentTab = targetTab;
    const headerTitle = document.getElementById("header-tab-title");
    const titleMap = {
      "listen-now": "Listen Now",
      "time-rhythm": "Rhythm",
      "artists": "Artists",
      "songs-albums": "Songs",
      "dna-rig": "Audio DNA"
    };
    if (headerTitle) headerTitle.textContent = titleMap[targetTab] || "Observatory";

    // Synchronize global subnav strips across tabs
    this.updateGlobalSubnavStrips();

    if (this.masterState) {
      const filtered = PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);
      if (targetTab === "listen-now") this.renderTabListenNow(filtered);
      if (targetTab === "time-rhythm") this.renderTabTimeRhythm();
      if (targetTab === "artists") this.renderTabArtists(filtered);
      if (targetTab === "songs-albums") this.renderTabSongsAlbums(filtered);
      if (targetTab === "dna-rig") this.renderTabDnaRig(filtered);
    }
 }

 async handleFileIngest(file) {
    if (!file) return;
    this.showToast("Syncing Backup...", `Analyzing ${file.name}`, "info");

    try {
      const text = await file.text();
      const rawJson = JSON.parse(text);
      PulseAnalytics.clearFilterCache();
      const diff = await pulseDB.syncBackup(rawJson, file.name);
      await this.loadDatabase();
      this.triggerSyncCelebration(diff);
    } catch (err) {
      console.error("Sync error", err);
      this.showToast("Sync Error", err.message, "error");
    }
 }

 triggerSyncCelebration(diff) {
    const totalSecs = Math.floor(diff.deltaMsAdded / 1000);
    const hrs = Math.floor(totalSecs / 3600);
    const remMins = Math.floor((totalSecs % 3600) / 60);
    const mins = Math.floor(totalSecs / 60);
    const timeFormatted = diff.deltaMsAdded >= 3600000
      ? `+${hrs}h ${remMins}m (${mins.toLocaleString()}m)`
      : `+${mins}m`;

    this.showToast("Sync Complete", `${timeFormatted}, +${diff.deltaPlaysAdded.toLocaleString()} plays, +${diff.newTracksCount.toLocaleString()} songs`, "success");

    const diffModal = document.getElementById("sync-diff-modal");
    if (diffModal) {
      document.getElementById("diff-modal-filename").textContent = diff.fileName;
      document.getElementById("diff-modal-time").textContent = timeFormatted;
      document.getElementById("diff-modal-plays").textContent = `+${diff.deltaPlaysAdded.toLocaleString()}`;
      document.getElementById("diff-modal-newtracks").textContent = `+${diff.newTracksCount.toLocaleString()}`;
      document.getElementById("diff-modal-totalhours").textContent = `${diff.totalHours}h`;
      diffModal.classList.remove("hidden");
    }
 }

 renderDatabaseHistory() {
    const tbody = document.getElementById("db-history-tbody");
    if (!tbody || !this.masterState) return;

    tbody.innerHTML = (this.masterState.syncHistory || []).map(h => {
      const badgeCls = h.source === "YouTube Music" ? "ytm" : (h.source === "Spotify" ? "sp" : (h.source === "Apple Music" ? "am" : ""));
      const badgeHtml = badgeCls ? `<span class="sync-src-badge ${badgeCls}">${h.source}</span>` : "";
      return `
      <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
        <td style="padding:8px 12px;">${new Date(h.uploadedAt).toLocaleDateString()}</td>
        <td style="padding:8px 12px; max-width:160px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${h.fileName}${badgeHtml}</td>
        <td style="padding:8px 12px; color:var(--accent-crimson);">+${Math.round(h.deltaMsAdded / 60000)}m</td>
        <td style="padding:8px 12px;">+${h.deltaPlaysAdded}</td>
        <td style="padding:8px 12px; font-weight:700;">${h.totalHours}h</td>
      </tr>
    `;
    }).join("");
 }

 renderEmptyState(isEmpty) {
    const dropzone = document.getElementById("initial-empty-dropzone");
    const mainArea = document.getElementById("main-tab-content-area");
    const masterNav = document.getElementById("universal-master-time-nav");
    const headerSynced = document.getElementById("header-synced-pill");
    const sidebarWm = document.getElementById("sidebar-watermark-text");

    if (isEmpty) {
      if (dropzone) dropzone.classList.remove("hidden");
      if (mainArea) mainArea.classList.add("hidden");
      if (masterNav) masterNav.classList.add("hidden");
      if (headerSynced) headerSynced.textContent = "No Backup Loaded";
      if (sidebarWm) sidebarWm.textContent = "Database: Empty";

      // Clear any active charts
      if (this.charts) {
        Object.keys(this.charts).forEach(key => {
          if (this.charts[key]) {
            this.charts[key].destroy();
            this.charts[key] = null;
          }
        });
      }
      if (this.constellationAnimId) {
        cancelAnimationFrame(this.constellationAnimId);
        this.constellationAnimId = null;
      }
    } else {
      if (dropzone) dropzone.classList.add("hidden");
      if (mainArea) mainArea.classList.remove("hidden");
      if (masterNav && this.currentTab !== "time-rhythm") masterNav.classList.remove("hidden");
    }
 }

 showToast(title, message, type = "info") {
    let container = document.getElementById("pulse-toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "pulse-toast-container";
      container.style.cssText = "position:fixed; top:20px; right:24px; z-index:9999; display:flex; flex-direction:column; gap:8px;";
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.style.cssText = `
      background: rgba(18, 18, 24, 0.94);
      backdrop-filter: blur(25px);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-left: 4px solid var(--accent-crimson);
      border-radius: 12px;
      padding: 10px 16px;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6);
      min-width: 260px;
    `;
    toast.innerHTML = `
      <div style="font-weight:700; font-size:13px; color:#fff; margin-bottom:2px;">${title}</div>
      <div style="font-size:11.5px; color:rgba(255,255,255,0.7);">${message}</div>
    `;

    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.3s ease";
      setTimeout(() => toast.remove(), 300);
    }, 4000);
 }

 // Format date utilities
 formatMonthName(monthStr) {
    return formatMonthLabel(monthStr, "full", false);
 }

 formatMonthShort(monthStr) {
    return formatMonthLabel(monthStr, "short", false);
 }

  renderCustomRangeCalendar() {
    const grid = document.getElementById("custom-cal-grid");
    const label = document.getElementById("custom-cal-month-label");
    const weekdays = document.getElementById("custom-cal-weekdays");
    const hint = document.getElementById("custom-cal-hint");
    if (!grid || !label) return;

    const level = this._calLevel || "days"; // 'days' | 'months' | 'years'
    const mode = this._calMode || "range";   // 'range' | 'single'
    const y = this._calViewYear ?? new Date().getFullYear();
    const m = this._calViewMonth ?? new Date().getMonth();
    const activeDaySet = new Set(this.availableDays || []);
    const activeMonthSet = new Set((this.availableDays || []).map(d => d.slice(0, 7)));
    const activeYearSet = new Set((this.availableDays || []).map(d => d.slice(0, 4)));

    if (weekdays) weekdays.classList.toggle("hidden", level !== "days");

    if (level === "years") {
      const startY = Math.floor(y / 12) * 12;
      label.textContent = `${startY} – ${startY + 11}`;
      grid.className = "custom-cal-grid-3x4";
      let html = "";
      for (let yr = startY; yr < startY + 12; yr++) {
        const isCur = yr === y;
        const hasD = activeYearSet.has(String(yr));
        html += `<button type="button" class="cal-tile ${isCur ? "active" : ""} ${hasD ? "has-data" : "no-data"}" data-cal-year="${yr}">${yr}</button>`;
      }
      grid.innerHTML = html;
      if (hint) hint.textContent = "Tap a year to view months";
      grid.querySelectorAll("[data-cal-year]").forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          this._calViewYear = parseInt(btn.getAttribute("data-cal-year"), 10);
          this._calLevel = "months";
          this.renderCustomRangeCalendar();
        };
      });
      return;
    }

    if (level === "months") {
      label.textContent = `${y}`;
      grid.className = "custom-cal-grid-3x4";
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      grid.innerHTML = months.map((name, idx) => {
        const ym = `${y}-${String(idx + 1).padStart(2, "0")}`;
        const isCur = idx === m;
        const hasD = activeMonthSet.has(ym);
        return `<button type="button" class="cal-tile ${isCur ? "active" : ""} ${hasD ? "has-data" : "no-data"}" data-cal-month="${idx}">${name}</button>`;
      }).join("");
      if (hint) hint.textContent = "Tap a month, or tap year above for decade";
      grid.querySelectorAll("[data-cal-month]").forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const chosenM = parseInt(btn.getAttribute("data-cal-month"), 10);
          this._calViewMonth = chosenM;
          if (mode === "month") {
            const ym = `${y}-${String(chosenM + 1).padStart(2, "0")}`;
            this.selectMonth(ym);
            document.getElementById("custom-range-popover")?.classList.add("hidden");
            return;
          }
          this._calLevel = "days";
          this.renderCustomRangeCalendar();
        };
      });
      return;
    }

    // Days view
    grid.className = "custom-cal-grid";
    const first = new Date(y, m, 1);
    const startWeekday = first.getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    label.textContent = first.toLocaleDateString("en-US", { month: "long", year: "numeric" });

    const pStart = mode === "single"
      ? (this.selectedDayDate || "")
      : (this._pendingRangeStart || this.customRangeStart || "");
    const pEnd = mode === "single"
      ? ""
      : (this._pendingRangeStart ? "" : (this.customRangeEnd || ""));

    if (hint) {
      if (mode === "single") {
        hint.textContent = "Tap month title to zoom out · tap a day to jump";
      } else {
        hint.textContent = this._pendingRangeStart
          ? `Start: ${this.formatDateShort(this._pendingRangeStart)} — tap an end date`
          : "Tap month title to zoom out · pick start & end";
      }
    }

    let cells = "";
    for (let i = 0; i < startWeekday; i++) {
      cells += `<span class="cal-day cal-empty"></span>`;
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const isStart = iso === pStart;
      const isEnd = Boolean(pEnd && iso === pEnd);
      const inRange = Boolean(pStart && pEnd && iso > pStart && iso < pEnd);
      const hasData = activeDaySet.has(iso);
      const cls = [
        "cal-day",
        isStart ? "range-start" : "",
        isEnd ? "range-end" : "",
        inRange ? "in-range" : "",
        hasData ? "has-data" : "no-data"
      ].filter(Boolean).join(" ");
      cells += `<button type="button" class="${cls}" data-cal-iso="${iso}">${d}</button>`;
    }
    grid.innerHTML = cells;

    grid.querySelectorAll("[data-cal-iso]").forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const iso = btn.getAttribute("data-cal-iso");
        if (mode === "single") {
          this.selectedDayDate = iso;
          const dayLbl = document.getElementById("global-day-cal-label");
          if (dayLbl) dayLbl.textContent = this.formatDateShort(iso);
          document.getElementById("custom-range-popover")?.classList.add("hidden");
          this.setMasterTimeMode("daily");
          return;
        }
        if (!this._pendingRangeStart) {
          this._pendingRangeStart = iso;
          this.renderCustomRangeCalendar();
        } else {
          const a = this._pendingRangeStart;
          const b = iso;
          this._pendingRangeStart = null;
          this.customRangeStart = a <= b ? a : b;
          this.customRangeEnd = a <= b ? b : a;
          document.getElementById("custom-range-popover")?.classList.add("hidden");
          document.getElementById("custom-range-trigger")?.setAttribute("aria-expanded", "false");
          this.setMasterTimeMode("custom");
        }
      };
    });
  }

  formatDateShort(dateStr) {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
 }

 formatDateLong(dateStr) {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
 }
}

// Robust bootstrap resilient to document.readyState
function bootPulseApp() {
 try {
    const app = new BitChordPulseApp();
    window.__pulseApp = app;
    app.init();
 } catch (err) {
    console.error("Critical error during MuStats initialization:", err);
 }
}

if (document.readyState === "loading") {
 document.addEventListener("DOMContentLoaded", bootPulseApp);
} else {
 bootPulseApp();
}
