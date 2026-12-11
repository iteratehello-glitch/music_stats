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
import { replayVideo } from "./replay-video.js";
import { icon } from "./icons.js";
import { formatMonthLabel, formatMonthFull, formatMonthCompact, formatDateFull, formatHour12, formatNumber, pluralize } from "./formatters.js";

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

    this.monthMetric = "hours"; // 'hours' or 'plays'
    this.heatmapViewMode = "github"; // 'github' or 'month-cover'

    // Library Tab Reactive State
    this.activeLibraryTab = "all-songs"; // 'all-songs' | 'albums' | 'consistent' | 'skipped'
    this.librarySearchQuery = "";
    this.librarySortBy = "hours-desc";
    this.libraryGenreFilter = "all";

    this.charts = {};
    this.constellationAnimId = null;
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
    this.attachEventListeners();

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
    try {
      this.masterState = await pulseDB.getMasterState();

      if (!this.masterState.tracks || this.masterState.tracks.length === 0) {
        this.renderEmptyState(true);
      } else {
        this.renderEmptyState(false);
        this.extractDatesAndMonths();
        this.renderApplication();
      }
    } catch (err) {
      console.error("Failed to load IndexedDB state:", err);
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

 renderHeaderAndStatus() {
    const watermarkText = this.masterState.watermark
      ? new Date(this.masterState.watermark).toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit"
        })
      : "No Data";

    const sidebarWm = document.getElementById("sidebar-watermark-text");
    const headerSynced = document.getElementById("header-synced-pill");

    if (sidebarWm) sidebarWm.textContent = `Synced: ${watermarkText}`;
    if (headerSynced) headerSynced.textContent = `Synced: ${watermarkText}`;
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
    const weeklySubnav = document.getElementById("subnav-weekly-bar");
    const dailySubnav = document.getElementById("subnav-daily-bar");

    yearlySubnav?.classList.toggle("hidden", mode !== "yearly");
    monthlySubnav?.classList.toggle("hidden", mode !== "monthly");
    weeklySubnav?.classList.toggle("hidden", mode !== "weekly");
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

    allTimePanel?.classList.toggle("hidden", mode !== "all-time" && mode !== "yearly");
    monthlyPanel?.classList.toggle("hidden", mode !== "monthly");
    weeklyPanel?.classList.toggle("hidden", mode !== "weekly");
    dailyPanel?.classList.toggle("hidden", mode !== "daily");

    if (mode === "all-time" || mode === "yearly") {
      const filterKey = mode === "yearly" ? (this.selectedYear || "all") : "all";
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
    const artists = PulseAnalytics.computeArtistLeaderboard(filtered, "primary");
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
    if (anthemStats) anthemStats.textContent = `${(topSong.ms / 3600000).toFixed(1)} hrs • ${topSong.plays} plays`;

    if (anthemArt && topSong.id) {
      anthemArt.setAttribute("data-track-art", topSong.id);
      anthemArt.setAttribute("referrerpolicy", "no-referrer");
      anthemArt.src = artEngine.getTrackArtworkUrl(topSong, this.masterState.artMap, hd => {
        anthemArt.src = hd;
      }, { size: "hd" });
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
              <div class="podium-metric">${a.hours} hrs • ${a.plays} plays</div>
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

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, "rgba(250, 36, 60, 0.35)");
    gradient.addColorStop(1, "rgba(250, 36, 60, 0.0)");

    const labels = dailyData.dailySeries.map(d => this.formatDateShort(d.date));
    const hours = dailyData.dailySeries.map(d => d.hours);

    this.charts.dailyTrend = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            data: hours,
            borderColor: "#FA243C",
            backgroundColor: gradient,
            borderWidth: 2.5,
            tension: 0.36,
            fill: true,
            pointRadius: 3,
            pointBackgroundColor: "#FA243C",
            pointHoverRadius: 6,
            pointHoverBackgroundColor: "#FFFFFF"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#1c1c1e",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            titleColor: "#FFFFFF",
            bodyColor: "#FFFFFF",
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
              color: "rgba(255, 255, 255, 0.35)",
              font: { family: "Inter", size: 10 },
              maxTicksLimit: 12
            }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.35)",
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

    const labels = culturalData.culturalDistribution.map(c => c.name.split(" ")[0]);
    const values = culturalData.culturalDistribution.map(c => c.percent);

    this.charts.sonicRadar = new Chart(canvas, {
      type: "radar",
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: "rgba(250, 36, 60, 0.25)",
            borderColor: "#FA243C",
            borderWidth: 2,
            pointBackgroundColor: "#FF5E7E",
            pointBorderColor: "#FFFFFF",
            pointHoverBackgroundColor: "#FFFFFF",
            pointHoverBorderColor: "#FA243C",
            pointRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
            borderWidth: 1,
            callbacks: {
              label: ctx => ` ${ctx.label}: ${ctx.parsed.r}%`
            }
          }
        },
        scales: {
          r: {
            grid: { color: "rgba(255, 255, 255, 0.06)" },
            angleLines: { color: "rgba(255, 255, 255, 0.08)" },
            pointLabels: {
              color: "rgba(255, 255, 255, 0.65)",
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
      document.getElementById("ln-months-pill-strip"),
      document.getElementById("months-pill-strip")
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
      document.getElementById("btn-ln-month-prev"),
      document.getElementById("btn-month-prev")
    ].filter(Boolean);

    const nextBtns = [
      document.getElementById("btn-global-month-next"),
      document.getElementById("btn-ln-month-next"),
      document.getElementById("btn-month-next")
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
    const monthArtists = PulseAnalytics.computeArtistLeaderboard(monthState, "primary");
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
    if (artistMeta) artistMeta.textContent = `${topArtist.hours} hrs • ${topArtist.plays} plays`;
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

    this.charts.monthDays = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: hoursData,
            backgroundColor: "rgba(250, 36, 60, 0.8)",
            hoverBackgroundColor: "#FF6B81",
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
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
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
            ticks: { color: "rgba(255, 255, 255, 0.4)", font: { family: "Inter", size: 10 } }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.4)",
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

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 260);
    gradient.addColorStop(0, "rgba(250, 36, 60, 0.95)");
    gradient.addColorStop(1, "rgba(255, 94, 126, 0.35)");

    this.charts.weeklyDays = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          data: hoursData,
          backgroundColor: gradient,
          borderRadius: 8,
          borderSkipped: false,
          maxBarThickness: 38
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            titleColor: "#FA243C",
            bodyColor: "#FFFFFF",
            borderColor: "rgba(250, 36, 60, 0.35)",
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
            ticks: { color: "rgba(255, 255, 255, 0.65)", font: { size: 11.5, family: "Inter" } }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.05)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.45)",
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

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 240);
    gradient.addColorStop(0, "rgba(250, 36, 60, 0.4)");
    gradient.addColorStop(1, "rgba(250, 36, 60, 0.0)");

    this.charts.dailyHourly = new Chart(canvas, {
      type: isProjected ? "line" : "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            borderColor: "#FA243C",
            backgroundColor: isProjected ? gradient : "rgba(250, 36, 60, 0.8)",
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
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
            borderWidth: 1,
            callbacks: {
              label: ctx => isProjected ? ` ${ctx.parsed.y} hrs listened` : ` ${ctx.parsed.y} plays`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255, 255, 255, 0.4)", font: { family: "Inter", size: 10 }, maxTicksLimit: 12 }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.4)",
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
    const monthFilter = (!this.selectedMonth || this.selectedMonth === "all")
      ? (this.heatmapViewMode === "github" ? String(currentYear) : (this.availableMonths?.[this.availableMonths.length - 1] || "all"))
      : this.selectedMonth;
    const filteredMonth = PulseAnalytics.filterState(this.masterState, monthFilter, false);

    this.renderMonthSummaryStrip(filteredMonth);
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

      const activeMonthStr = (!this.selectedMonth || this.selectedMonth === "all")
        ? (this.availableMonths?.[this.availableMonths.length - 1] || "2026-11")
        : this.selectedMonth;
      const monthName = this.formatMonthName(activeMonthStr);
      document.getElementById("heatmap-display-title").textContent = `${monthName} Calendar (Cover Art View)`;
      document.getElementById("heatmap-display-subtitle").textContent = "Every day displays the album artwork of your #1 most played anthem";
      this.renderMonthCalendarCoverView(filteredMonth);
    }
 }

 renderTimeNavigatorBar() {
    const strip = document.getElementById("months-pill-strip");
    if (!strip) return;

    const isMonthCover = this.heatmapViewMode === "month-cover";
    const activeMonth = (!this.selectedMonth || this.selectedMonth === "all")
      ? (isMonthCover && this.availableMonths?.length > 0 ? this.availableMonths[this.availableMonths.length - 1] : "all")
      : this.selectedMonth;

    let html = `<button class="month-pill-btn ${this.selectedMonth === 'all' && !isMonthCover ? 'active' : ''}" data-month="all">All Months</button>`;

    if (this.availableMonths) {
      this.availableMonths.forEach(m => {
        const label = this.formatMonthShort(m);
        const isActive = activeMonth === m ? "active" : "";
        html += `<button class="month-pill-btn ${isActive}" data-month="${m}">${label}</button>`;
      });
    }

    strip.innerHTML = html;

    strip.querySelectorAll(".month-pill-btn").forEach(btn => {
      btn.onclick = () => {
        const m = btn.getAttribute("data-month");
        this.selectedMonth = m;
        this.renderTabTimeRhythm();
      };
    });

    const prevBtn = document.getElementById("btn-month-prev");
    const nextBtn = document.getElementById("btn-month-next");

    if (prevBtn) {
      prevBtn.onclick = () => {
        const curr = (!this.selectedMonth || this.selectedMonth === "all")
          ? (this.availableMonths?.length > 0 ? this.availableMonths[this.availableMonths.length - 1] : null)
          : this.selectedMonth;
        const idx = this.availableMonths ? this.availableMonths.indexOf(curr) : -1;
        if (idx > 0) {
          this.selectedMonth = this.availableMonths[idx - 1];
          this.renderTabTimeRhythm();
        } else if (idx === 0 && !isMonthCover) {
          this.selectedMonth = "all";
          this.renderTabTimeRhythm();
        }
      };
    }

    if (nextBtn) {
      nextBtn.onclick = () => {
        const curr = (!this.selectedMonth || this.selectedMonth === "all")
          ? (this.availableMonths?.length > 0 ? this.availableMonths[0] : null)
          : this.selectedMonth;
        const idx = this.availableMonths ? this.availableMonths.indexOf(curr) : -1;
        if (idx >= 0 && idx < this.availableMonths.length - 1) {
          this.selectedMonth = this.availableMonths[idx + 1];
          this.renderTabTimeRhythm();
        } else if (idx === this.availableMonths.length - 1 && !isMonthCover) {
          this.selectedMonth = "all";
          this.renderTabTimeRhythm();
        }
      };
    }
 }

 renderMonthSummaryStrip(filteredMonth) {
    const kpis = PulseAnalytics.computeHeroKPIs(filteredMonth);
    const artists = PulseAnalytics.computeArtistLeaderboard(filteredMonth, "primary");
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
    const subviewToggle = document.getElementById("cal-subview-toggle");
    const weekdayHeader = document.getElementById("cal-weekday-header-row");
    if (!container) return;

    if (!this.availableMonths || this.availableMonths.length === 0) {
      container.innerHTML = `<div style="padding:24px; color:var(--text-tertiary); text-align:center; grid-column:1/-1;">No monthly records found</div>`;
      if (galleryContainer) galleryContainer.innerHTML = `<div style="padding:24px; color:var(--text-tertiary); text-align:center;">No monthly records found</div>`;
      return;
    }

    let monthStr = this.selectedMonth;
    if (!monthStr || monthStr === "all") {
      monthStr = this.availableMonths[this.availableMonths.length - 1];
    }

    if (!monthStr || !monthStr.includes("-")) return;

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

    const labels = Array.from({ length: 24 }, (_, i) => `${i}`);
    const dataValues = dayData.projectedHourlyHours;

    this.charts.inspectorHourly = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: "rgba(250, 36, 60, 0.75)",
            hoverBackgroundColor: "#FF6B81",
            borderRadius: 4
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
            borderWidth: 1,
            callbacks: {
              title: items => `${items[0].label}:00`,
              label: ctx => ` ${ctx.parsed.y} hrs`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255, 255, 255, 0.3)", font: { family: "Inter", size: 9 }, maxTicksLimit: 12 }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: { color: "rgba(255, 255, 255, 0.3)", font: { family: "Inter", size: 9 }, callback: v => `${v}h` }
          }
        }
      }
    });
 }

 renderCircadianChart(hourlyData) {
    const canvas = document.getElementById("chart-circadian-curve");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.circadian) this.charts.circadian.destroy();

    const ctx = canvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 200);
    gradient.addColorStop(0, "rgba(250, 36, 60, 0.35)");
    gradient.addColorStop(1, "rgba(250, 36, 60, 0.0)");

    const labels = Array.from({ length: 24 }, (_, i) => formatHour12(i));

    this.charts.circadian = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [
          {
            data: hourlyData.hourlyPlays,
            borderColor: "#FA243C",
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
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#1c1c1e",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            titleColor: "#FFFFFF",
            bodyColor: "#FFFFFF",
            callbacks: {
              label: ctx => ` ${formatNumber(ctx.parsed.y)} plays`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255, 255, 255, 0.45)", font: { family: "Inter", size: 10 }, maxTicksLimit: 9 }
          },
          y: {
            beginAtZero: true,
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: { color: "rgba(255, 255, 255, 0.45)", font: { family: "Inter", size: 10 }, callback: v => `${formatNumber(v)} plays` }
          }
        }
      }
    });
 }

 renderWeeklyBarsChart(weeklyData) {
    const canvas = document.getElementById("chart-weekly-bars");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.weeklyBars) this.charts.weeklyBars.destroy();

    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 220);
    grad.addColorStop(0, "rgba(250, 36, 60, 0.95)");
    grad.addColorStop(1, "rgba(255, 94, 126, 0.25)");

    this.charts.weeklyBars = new Chart(canvas, {
      type: "bar",
      data: {
        labels: weeklyData.daysOfWeek,
        datasets: [
          {
            data: weeklyData.radarAveragesHours,
            backgroundColor: grad,
            hoverBackgroundColor: "#FF5E7E",
            borderRadius: 10,
            borderSkipped: false,
            maxBarThickness: 28
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#1c1c1e",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            titleColor: "#FFFFFF",
            bodyColor: "#FFFFFF",
            callbacks: {
              label: ctx => ` ${ctx.parsed.y} hrs average`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255, 255, 255, 0.65)", font: { family: "Inter", size: 11, weight: "600" } }
          },
          y: {
            beginAtZero: true,
            grid: { color: "rgba(255, 255, 255, 0.05)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.45)",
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

    const isSingleYear = this.masterTimeMode === "yearly";
    const labels = monthlyYearly.monthsSummary.map(m => formatMonthLabel(m.month, "short", isSingleYear));
    const rawMonths = monthlyYearly.monthsSummary.map(m => m.month);
    const dataValues = monthlyYearly.monthsSummary.map(m =>
      this.monthMetric === "hours" ? parseFloat(m.totalHours) : m.plays
    );

    const ctx = canvas.getContext("2d");
    const mGrad = ctx.createLinearGradient(0, 0, 0, 260);
    mGrad.addColorStop(0, "rgba(250, 36, 60, 0.95)");
    mGrad.addColorStop(1, "rgba(250, 36, 60, 0.22)");

    this.charts.monthlyHorizon = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: mGrad,
            hoverBackgroundColor: "#FF5E7E",
            borderRadius: 10,
            borderSkipped: false,
            maxBarThickness: 36
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#1c1c1e",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            titleColor: "#FFFFFF",
            bodyColor: "#FFFFFF",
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
            ticks: { color: "rgba(255, 255, 255, 0.5)", font: { family: "Inter" } }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: {
              color: "rgba(255, 255, 255, 0.35)",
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
    const data = PulseAnalytics.computeArtistLeaderboard(filtered, "primary");

    // 1. Interactive Artist Gravity Constellation vs Mobile Collaborations Switcher
    const constToggle = document.getElementById("constellation-view-toggle");
    const canvasWrap = document.getElementById("constellation-canvas-wrap");
    const collabsView = document.getElementById("constellation-collabs-view");

    // Automatically default to clean Collaborations list on mobile devices (< 768px)
    if (this._userConstellationMode === undefined) {
      this._userConstellationMode = (window.innerWidth < 768) ? "collabs" : "canvas";
    }

    const applyConstellationMode = (mode) => {
      this._userConstellationMode = mode;
      if (constToggle) {
        constToggle.querySelectorAll(".view-toggle-btn").forEach(btn => {
          btn.classList.toggle("active", btn.getAttribute("data-constellation-view") === mode);
        });
      }
      if (mode === "collabs") {
        if (canvasWrap) canvasWrap.classList.add("hidden");
        if (collabsView) collabsView.classList.remove("hidden");
      } else {
        if (canvasWrap) canvasWrap.classList.remove("hidden");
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
              <div class="podium-metric">${a.hours} hrs • ${a.plays} plays</div>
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
    const container = document.getElementById("constellation-collabs-view");
    if (!container) return;

    const topArtists = (artistsList || []).slice(0, 12);
    if (topArtists.length === 0) {
      container.innerHTML = `<div style="text-align:center; padding:20px; color:var(--text-tertiary);">No artists found</div>`;
      return;
    }

    const allTracks = (filteredState && filteredState.tracks && filteredState.tracks.length > 0)
      ? filteredState.tracks
      : (this.masterState?.tracks || []);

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

    // Find all collaborations
    const collabs = [];
    for (let i = 0; i < topArtists.length; i++) {
      for (let j = i + 1; j < topArtists.length; j++) {
        const artistA = topArtists[i];
        const artistB = topArtists[j];
        const shared = [];
        allTracks.forEach(t => {
          if (trackMatchesArtist(t, artistA.name) && trackMatchesArtist(t, artistB.name)) {
            shared.push(t.title);
          }
        });
        if (shared.length > 0) {
          const unique = Array.from(new Set(shared));
          collabs.push({
            artistA,
            artistB,
            count: unique.length,
            tracks: unique
          });
        }
      }
    }
    collabs.sort((a, b) => b.count - a.count);

    // Group top artists by cultural world
    const worldsMap = new Map();
    topArtists.forEach(a => {
      const w = PulseAnalytics.classifyCulturalWorld({ artist: a.name, title: "" });
      const wName = w?.name || "Other Worlds";
      if (!worldsMap.has(wName)) {
        worldsMap.set(wName, { name: wName, color: w?.color || "#FA243C", artists: [] });
      }
      worldsMap.get(wName).artists.push(a);
    });

    let html = `
      <div>
        <div class="collabs-view-section-title">
          <span> Direct Collaborations</span>
          <span style="font-size:11px; font-weight:500; color:var(--text-tertiary);">${collabs.length} connection${collabs.length > 1 ? "s" : ""}</span>
        </div>
        <div class="collabs-cards-grid">
    `;

    if (collabs.length === 0) {
      html += `<div style="color:var(--text-tertiary); padding:16px;">No multi-artist collaborations recorded among top artists.</div>`;
    } else {
      collabs.forEach(c => {
        const fallback = "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=120";
        const sampleTracks = c.tracks.slice(0, 3).map(t => `<span class="collab-track-chip" title="${t}">${t}</span>`).join("");
        const moreCount = c.tracks.length - 3;
        const moreStr = moreCount > 0 ? `<span class="collab-track-chip" style="color:var(--accent-rose); font-weight:600;">+${moreCount} more</span>` : "";

        html += `
          <div class="collab-pair-card">
            <div class="collab-pair-header">
              <div class="collab-artist-unit" data-artist-name="${encodeURIComponent(c.artistA.name)}">
                <div class="collab-avatar-wrap">
                  <img class="collab-avatar-img" data-artist-portrait="${encodeURIComponent(c.artistA.name)}" src="${fallback}" alt="${c.artistA.name}" />
                  <span class="collab-avatar-rank">#${c.artistA.rank || 1}</span>
                </div>
                <div class="collab-artist-meta">
                  <div class="collab-artist-name">${c.artistA.name}</div>
                  <div class="collab-artist-sub">${c.artistA.hours}h • ${c.artistA.plays}p</div>
                </div>
              </div>

              <div class="collab-connector-pill">
                <span> ${c.count} track${c.count > 1 ? "s" : ""}</span>
              </div>

              <div class="collab-artist-unit" data-artist-name="${encodeURIComponent(c.artistB.name)}" style="justify-content: flex-end; text-align: right;">
                <div class="collab-artist-meta">
                  <div class="collab-artist-name">${c.artistB.name}</div>
                  <div class="collab-artist-sub">${c.artistB.hours}h • ${c.artistB.plays}p</div>
                </div>
                <div class="collab-avatar-wrap">
                  <img class="collab-avatar-img" data-artist-portrait="${encodeURIComponent(c.artistB.name)}" src="${fallback}" alt="${c.artistB.name}" />
                  <span class="collab-avatar-rank">#${c.artistB.rank || 1}</span>
                </div>
              </div>
            </div>

            <div class="collab-tracks-preview">
              ${sampleTracks}
              ${moreStr}
            </div>
          </div>
        `;
      });
    }

    html += `
        </div>
      </div>

      <div>
        <div class="collabs-view-section-title">
          <span> Sonic Galaxies (Shared Worlds)</span>
          <span style="font-size:11px; font-weight:500; color:var(--text-tertiary);">${worldsMap.size} worlds</span>
        </div>
        <div class="galaxy-clusters-grid">
    `;

    worldsMap.forEach(w => {
      const chips = w.artists.map(a => `
        <span class="galaxy-artist-chip" data-artist-name="${encodeURIComponent(a.name)}">
          <span class="galaxy-chip-rank">#${a.rank || 1}</span>
          <span class="galaxy-chip-name">${a.name}</span>
          <span class="galaxy-chip-hrs">${a.hours}h</span>
        </span>
      `).join("");

      html += `
        <div class="galaxy-cluster-card">
          <div class="galaxy-cluster-header">
            <span class="galaxy-cluster-title" style="color:${w.color};">
              <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${w.color};"></span>
              ${w.name}
            </span>
            <span class="galaxy-cluster-count">${w.artists.length} artists</span>
          </div>
          <div class="galaxy-artists-flex">
            ${chips}
          </div>
        </div>
      `;
    });

    html += `
        </div>
      </div>
    `;

    container.innerHTML = html;

    // Load artist portraits asynchronously
    topArtists.forEach(a => {
      artEngine.getArtistPortrait(a.name, this.masterState?.searchHistory, this.masterState?.portraitMap, a.topTracks)
        .then(url => {
          if (!url) return;
          container.querySelectorAll(`img[data-artist-portrait="${encodeURIComponent(a.name)}"]`).forEach(img => {
            img.src = url;
          });
        });
    });

    // Wire up clicks to open artist drawers
    container.querySelectorAll("[data-artist-name]").forEach(el => {
      el.onclick = () => {
        const name = decodeURIComponent(el.getAttribute("data-artist-name"));
        const artist = topArtists.find(x => x.name === name);
        if (artist) this.openArtistDrawer(artist);
      };
    });
 }

  async renderArtistOrigins(filtered) {
    const canvas = document.getElementById("artists-world-map-canvas");
    const chartCanvas = document.getElementById("chart-artist-countries");
    const listEl = document.getElementById("artists-country-breakdown-list");
    const badgeEl = document.getElementById("badge-top-country");
    const tooltipEl = document.getElementById("world-map-tooltip");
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
    if (badgeEl) {
      badgeEl.textContent = geoCountries[0] ? `Top Origin: ${geoCountries[0].country} (${geoCountries[0].percent}%)` : "Top Origin: —";
    }

    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(300, rect.width || 560);
    const H = Math.max(220, rect.height || 310);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);

    // Load Natural Earth 110m TopoJSON once and cache in memory
    if (!this._worldAtlasGeo && typeof d3 !== "undefined" && typeof topojson !== "undefined") {
      try {
        const res = await fetch("./assets/world-110m.json");
        const atlas = await res.json();
        const geo = topojson.feature(atlas, atlas.objects.countries);
        // Filter out Antarctica (010) for cleaner visual framing
        geo.features = geo.features.filter(f => String(f.id) !== "010");
        this._worldAtlasGeo = geo;
      } catch (e) {
        console.warn("World atlas load failed:", e);
      }
    }

    const isoMap = new Map();
    geoCountries.forEach(c => { if (c.iso) isoMap.set(String(c.iso), c); });

    const useD3 = Boolean(this._worldAtlasGeo && typeof d3 !== "undefined");
    const projection = useD3
      ? d3.geoNaturalEarth1().fitExtent([[10, 12], [W - 10, H - 12]], this._worldAtlasGeo)
      : null;
    const geoPath = useD3 ? d3.geoPath(projection, ctx) : null;

    const projectPt = (lat, lon) => {
      if (projection) {
        const pt = projection([lon, lat]);
        if (pt) return { x: pt[0], y: pt[1] };
      }
      return { x: ((lon + 180) / 360) * W, y: ((90 - lat) / 180) * H };
    };

    if (this._originsAnimId) {
      cancelAnimationFrame(this._originsAnimId);
      this._originsAnimId = null;
    }

    let activeHover = null;
    const hexToRgba = (hex, a) => {
      const clean = (hex || "#F43F5E").replace("#", "");
      const num = parseInt(clean.length === 3 ? clean.split("").map(x => x + x).join("") : clean, 16);
      const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
      return `rgba(${r},${g},${b},${a})`;
    };

    const drawMap = (hoveredCountry = null, phase = 0) => {
      ctx.clearRect(0, 0, W, H);

      // Deep midnight backdrop (#090B10)
      ctx.fillStyle = "#090B10";
      ctx.fillRect(0, 0, W, H);

      const centroidMap = new Map();

      if (useD3 && geoPath) {
        // Draw every real country polygon silhouette
        this._worldAtlasGeo.features.forEach(feat => {
          const match = isoMap.get(String(feat.id).padStart(3, "0"));
          ctx.beginPath();
          geoPath(feat);
          if (match) {
            ctx.fillStyle = hoveredCountry === match ? match.color : hexToRgba(match.color, 0.65);
            ctx.fill();
            ctx.strokeStyle = hoveredCountry === match ? "#FFFFFF" : match.color;
            ctx.lineWidth = hoveredCountry === match ? 1.6 : 0.9;
            ctx.stroke();

            const cent = geoPath.centroid(feat);
            if (cent && !isNaN(cent[0]) && !isNaN(cent[1])) {
              centroidMap.set(match.country, { x: cent[0], y: cent[1] });
            }
          } else {
            ctx.fillStyle = "#161922";
            ctx.fill();
            ctx.strokeStyle = "#252A37";
            ctx.lineWidth = 0.75;
            ctx.stroke();
          }
        });
      }

      // Concentric Translucent Sonar/Ripple Waves (Zero dots, zero nodes, zero flight arcs)
      const maxHours = Math.max(1, ...geoCountries.map(c => c.hours));
      const labelOffsets = {
        "South Korea": { dx: -28, dy: -16, align: "right" },
        "Japan": { dx: 26, dy: 12, align: "left" },
        "Germany": { dx: 22, dy: -16, align: "left" },
        "United Kingdom": { dx: -24, dy: -14, align: "right" }
      };
      const placedLabels = [];

      geoCountries.forEach((c, idx) => {
        const p = centroidMap.get(c.country) || projectPt(c.lat, c.lon);
        const shareScale = 0.65 + (c.hours / maxHours) * 0.85;
        c._px = p.x; c._py = p.y; c._pr = 26 * shareScale;

        // 4 concentric translucent pulsing ripple rings
        for (let ring = 0; ring < 4; ring++) {
          const prog = ((phase * 0.35 + ring * 0.25 + idx * 0.12) % 1);
          const rad = (10 + prog * 46) * shareScale;
          const alpha = (1 - prog) * (hoveredCountry === c ? 0.42 : 0.28);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.strokeStyle = hexToRgba(c.color, alpha);
          ctx.lineWidth = hoveredCountry === c ? 1.8 : 1.25;
          ctx.stroke();
        }

        // Direct 2-line typography beside each highlighted country
        const customOffset = labelOffsets[c.country];
        const lx = customOffset ? p.x + customOffset.dx : p.x + 14;
        const ly = customOffset ? p.y + customOffset.dy : p.y - 6;
        const align = customOffset ? customOffset.align : "left";
        const collides = !customOffset && placedLabels.some(pl => Math.abs(pl.x - lx) < 76 && Math.abs(pl.y - ly) < 28);

        if (hoveredCountry === c || !collides) {
          placedLabels.push({ x: lx, y: ly });
          ctx.save();
          ctx.textAlign = align;
          ctx.textBaseline = "middle";

          // Line 1: Bold 13px Country Name with dark text halo
          ctx.font = "700 13px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(9, 11, 16, 0.88)";
          ctx.strokeText(c.country, lx, ly);
          ctx.fillStyle = "#FFFFFF";
          ctx.fillText(c.country, lx, ly);

          // Line 2: Medium 11px Artist count
          const subTxt = pluralize(c.artistCount, "artist");
          ctx.font = "500 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
          ctx.strokeText(subTxt, lx, ly + 14);
          ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
          ctx.fillText(subTxt, lx, ly + 14);
          ctx.restore();
        }
      });
    };

    const startPhase = performance.now();
    const animateMap = (now) => {
      if (!document.body.contains(canvas) || this.currentTab !== "artists") {
        this._originsAnimId = null;
        return;
      }
      drawMap(activeHover, (now - startPhase) / 1000);
      this._originsAnimId = requestAnimationFrame(animateMap);
    };
    this._originsAnimId = requestAnimationFrame(animateMap);

    const syncHighlight = (hit) => {
      activeHover = hit;
      drawMap(hit, (performance.now() - startPhase) / 1000);
      if (tooltipEl) {
        if (hit) {
          tooltipEl.classList.remove("hidden");
          tooltipEl.innerHTML = `<strong>${hit.country}</strong> · ${hit.hours}h (${hit.percent}%)<br/><span>${hit.topArtists.join(", ")}</span>`;
        } else {
          tooltipEl.classList.add("hidden");
        }
      }
      if (listEl) {
        listEl.querySelectorAll(".world-country-item").forEach(row => {
          const isMatch = hit && row.dataset.country === hit.country;
          row.style.background = isMatch ? "rgba(255,255,255,0.06)" : "";
          row.style.borderColor = isMatch ? (hit.color || "rgba(255,255,255,0.20)") : "";
        });
      }
    };

    const handlePointer = (clientX, clientY) => {
      const crect = canvas.getBoundingClientRect();
      const mx = clientX - crect.left;
      const my = clientY - crect.top;
      let hit = null;
      for (const c of geoCountries) {
        if (Math.hypot((c._px || 0) - mx, (c._py || 0) - my) <= Math.max(24, c._pr || 24)) {
          hit = c; break;
        }
      }
      canvas.style.cursor = hit ? "pointer" : "default";
      syncHighlight(hit);
    };

    canvas.onmousemove = e => handlePointer(e.clientX, e.clientY);
    canvas.onclick = e => handlePointer(e.clientX, e.clientY);
    canvas.onmouseleave = () => syncHighlight(null);

    if (chartCanvas && typeof Chart !== "undefined") {
      if (this.charts.artistCountries) this.charts.artistCountries.destroy();
      const topCountries = geoCountries.slice(0, 6);
      const barCtx = chartCanvas.getContext("2d");
      const barGradients = topCountries.map(c => {
        const g = barCtx.createLinearGradient(0, 0, Math.max(240, chartCanvas.width || 320), 0);
        const [c1, c2] = c.gradient || [c.color, c.color];
        g.addColorStop(0, c1);
        g.addColorStop(1, c2);
        return g;
      });
      this.charts.artistCountries = new Chart(chartCanvas, {
        type: "bar",
        data: {
          labels: topCountries.map(c => c.country),
          datasets: [{
            data: topCountries.map(c => c.hours),
            backgroundColor: barGradients,
            borderRadius: 8,
            barThickness: 22
          }]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: "#1c1c1e",
              borderColor: "rgba(255, 255, 255, 0.15)",
              borderWidth: 1,
              callbacks: {
                label: ctx => {
                  const item = topCountries[ctx.dataIndex];
                  return ` ${item.hours} hrs (${item.percent}%) · ${formatNumber(item.plays)} plays`;
                }
              }
            }
          },
          scales: {
            x: { beginAtZero: true, grid: { color: "rgba(255,255,255,0.04)" }, ticks: { color: "rgba(255,255,255,0.5)", callback: v => `${v}h` } },
            y: { grid: { display: false }, ticks: { color: "#FFFFFF", font: { family: "Inter", size: 11, weight: "600" } } }
          }
        }
      });
    }

    if (listEl) {
      listEl.innerHTML = geoCountries.slice(0, 5).map(c => `
        <div class="world-country-item" data-country="${c.country}" style="cursor:pointer; transition:background 0.2s, border-color 0.2s;">
          <span class="world-country-left"><i style="background:${c.color};"></i><strong>${c.country}</strong></span>
          <span class="world-country-right">${c.hours}h · ${c.percent}% · ${pluralize(c.artistCount, "artist")}</span>
        </div>
      `).join("");

      listEl.querySelectorAll(".world-country-item").forEach(row => {
        const match = geoCountries.find(c => c.country === row.dataset.country);
        if (!match) return;
        row.onmouseenter = () => syncHighlight(match);
        row.onclick = () => syncHighlight(match);
        row.onmouseleave = () => syncHighlight(null);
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

    const worldAnchors = {
      "Indian Melodies & Indie": { x: centerX + (isMobile ? width * 0.05 : width * 0.08), y: centerY + height * 0.04, color: "#FA243C" },
      "Western Indie & Pop": { x: centerX - (isMobile ? width * 0.22 : width * 0.28), y: centerY - (isMobile ? height * 0.16 : height * 0.12), color: "#FF8A9E" },
      "J-Pop, Anime & Vocaloid": { x: centerX - (isMobile ? width * 0.20 : width * 0.24), y: centerY + (isMobile ? height * 0.22 : height * 0.26), color: "#FF5E7E" },
      default: { x: centerX, y: centerY, color: "#FA243C" }
    };

    const nodes = topArtists.map((a, i) => {
      const worldInfo = PulseAnalytics.classifyCulturalWorld({ artist: a.name, title: "" });
      const worldName = worldInfo?.name || "Indian Melodies & Indie";
      const worldColor = worldInfo?.color || "#FA243C";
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
          ctx.strokeStyle = "#FA243C";
          ctx.lineWidth = Math.max(2.6, 1.8 + edge.count * 0.1);
          ctx.globalAlpha = 1.0;
        } else if (isDimmed) {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.15;
        } else {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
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
          ctx.fillStyle = "#FA243C";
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
          ? "#FFFFFF"
          : (isConnected ? "#FA243C" : (node.rank === 1 ? "#FA243C" : "rgba(255, 255, 255, 0.22)"));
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
        ctx.fillStyle = isHovered ? "#FA243C" : "#18181b";
        drawPill(ctx, badgeX, badgeY, badgeW, badgeH, 7);
        ctx.strokeStyle = isHovered ? "#FA243C" : "rgba(255, 255, 255, 0.2)";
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
        ctx.shadowColor = "rgba(0, 0, 0, 0.95)";
        ctx.shadowBlur = 6;

        let dispName = node.name;
        const maxLen = isMobile ? 12 : 15;
        if (dispName.length > maxLen) dispName = dispName.slice(0, maxLen - 1) + "…";

        ctx.font = isHovered ? "bold 12px Inter, -apple-system, sans-serif" : (isMobile ? "600 9px Inter, -apple-system, sans-serif" : "600 11px Inter, -apple-system, sans-serif");
        ctx.fillStyle = isHovered ? "#FFFFFF" : (isConnected ? "#FFFFFF" : "rgba(255, 255, 255, 0.92)");
        ctx.fillText(dispName, node.x, node.y + r + (isMobile ? 11 : 15));

        ctx.font = isMobile ? "500 8.5px Inter, -apple-system, sans-serif" : "500 9.5px Inter, -apple-system, sans-serif";
        ctx.fillStyle = isHovered ? "#FF6B81" : (isConnected ? "#FF6B81" : "rgba(255, 255, 255, 0.65)");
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

    // Render daily history mini bar chart
    this.renderSongDailyHistoryChart(track);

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
 }

 renderSongDailyHistoryChart(track) {
    const canvas = document.getElementById("chart-deepdive-daily-history");
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.songDailyHistory) this.charts.songDailyHistory.destroy();

    const daysEntries = Object.entries(track.days || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const labels = daysEntries.map(e => {
      const parts = e[0].split("-");
      return `${parts[1]}/${parts[2]}`;
    });
    const dataValues = daysEntries.map(e => Math.round((e[1].ms || 0) / 60000));

    this.charts.songDailyHistory = new Chart(canvas, {
      type: "bar",
      data: {
        labels: labels.length > 0 ? labels : ["No Days"],
        datasets: [
          {
            data: dataValues.length > 0 ? dataValues : [0],
            backgroundColor: "rgba(250, 36, 60, 0.8)",
            borderRadius: 5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
            borderWidth: 1,
            callbacks: {
              label: ctx => ` ${ctx.parsed.y} mins played`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: "rgba(255, 255, 255, 0.4)", font: { family: "Inter", size: 10 } }
          },
          y: {
            grid: { color: "rgba(255, 255, 255, 0.04)" },
            ticks: { color: "rgba(255, 255, 255, 0.4)", font: { family: "Inter", size: 10 }, callback: v => `${v}m` }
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

    this.charts.sonicWorlds = new Chart(canvas, {
      type: "doughnut",
      data: {
        labels: culturalData.culturalDistribution.map(c => c.name),
        datasets: [
          {
            data: culturalData.culturalDistribution.map(c => c.percent),
            backgroundColor: culturalData.culturalDistribution.map(c => c.color),
            borderColor: "#09090B",
            borderWidth: 3,
            cutout: "70%"
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "rgba(18, 18, 24, 0.94)",
            borderColor: "rgba(255, 255, 255, 0.12)",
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
    if (!canvas || typeof Chart === "undefined") return;

    if (this.charts.audiophileEq) this.charts.audiophileEq.destroy();

    const state = filtered || PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);
    const monthlySummary = PulseAnalytics.computeMonthlyAndYearly(this.masterState, state).monthsSummary;
    const seenTrackIds = new Set();
    const labels = [];
    const newPct = [];
    const repeatPct = [];

    monthlySummary.forEach(m => {
      labels.push(formatMonthLabel(m.month, "short", this.masterTimeMode === "yearly"));
      const monthRows = (state.monthly || []).filter(x => x.month === m.month);
      let newMs = 0, repMs = 0;
      monthRows.forEach(r => {
        if (!seenTrackIds.has(r.trackId)) {
          seenTrackIds.add(r.trackId);
          newMs += r.ms || 0;
        } else {
          repMs += r.ms || 0;
        }
      });
      const tot = newMs + repMs;
      if (tot > 0) {
        newPct.push(Math.round((newMs / tot) * 100));
        repeatPct.push(100 - Math.round((newMs / tot) * 100));
      } else {
        newPct.push(0);
        repeatPct.push(0);
      }
    });

    this.charts.audiophileEq = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [
          { label: "New Discoveries", data: newPct, backgroundColor: "#FA243C", borderRadius: 4 },
          { label: "Repeat Favorites", data: repeatPct, backgroundColor: "rgba(255, 255, 255, 0.18)", borderRadius: 4 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: "rgba(255,255,255,0.7)", font: { family: "Inter", size: 11 } } },
          tooltip: {
            backgroundColor: "#1c1c1e",
            borderColor: "rgba(255, 255, 255, 0.15)",
            borderWidth: 1,
            callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y}%` }
          }
        },
        scales: {
          x: { stacked: true, grid: { display: false }, ticks: { color: "rgba(255,255,255,0.5)", font: { size: 10 } } },
          y: { stacked: true, beginAtZero: true, max: 100, grid: { color: "rgba(255,255,255,0.04)" }, ticks: { color: "rgba(255,255,255,0.4)", callback: v => `${v}%` } }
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
      : (filtered?.tracks || []).filter(t => t.primaryArtist === this._explorerArtist || (t.artists && t.artists.includes(this._explorerArtist))).sort((a, b) => (b.ms || 0) - (a.ms || 0));

    const top5 = pool.slice(0, 5);
    const maxPlays = Math.max(1, ...top5.map(t => t.plays || 1));

    barsEl.innerHTML = top5.map(t => {
      const pct = Math.max(12, Math.round(((t.plays || 1) / maxPlays) * 100));
      const art = artEngine.getTrackArtworkUrl(t, this.masterState.artMap);
      const hrs = (t.ms / 3600000).toFixed(1);
      return `
        <div class="streamed-bar-row" data-track-id="${t.id}" title="${t.title} — ${t.artist}">
          <img class="streamed-bar-thumb" ${this.artImgAttrs(t.id)} src="${art}" alt="" />
          <div class="streamed-bar-body">
            <div class="streamed-bar-head">
              <span class="streamed-bar-title">${t.title}</span>
              <span class="streamed-bar-meta">${formatNumber(t.plays)} plays · ${hrs}h</span>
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

    if (this.charts.tasteDonut) this.charts.tasteDonut.destroy();
    if (typeof Chart !== "undefined") {
      this.charts.tasteDonut = new Chart(canvas, {
        type: "doughnut",
        data: {
          labels: dist.map(d => d.name),
          datasets: [{ data: dist.map(d => d.percent), backgroundColor: dist.map(d => d.color), borderColor: "#09090B", borderWidth: 3, cutout: "68%" }]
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
            tooltip: { backgroundColor: "#1c1c1e", borderColor: "rgba(255,255,255,0.15)", borderWidth: 1, callbacks: { label: ctx => ` ${ctx.label}: ${ctx.parsed}%` } }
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
    const top5Covers = [...genreTracks].sort((a, b) => (b.ms || 0) - (a.ms || 0)).slice(0, 5);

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
    const demoTracks = [
      { id: "demo1", title: "Until I Found You", artist: "Stephen Sanchez", primaryArtist: "Stephen Sanchez", artists: ["Stephen Sanchez"], album: "Angel Face", ms: 14400000, plays: 82, last: new Date("2026-11-04T22:15:00Z").getTime(), days: { "2026-10-20": { ms: 3600000, plays: 20 }, "2026-11-01": { ms: 5400000, plays: 31 }, "2026-11-04": { ms: 5400000, plays: 31 } } },
      { id: "demo2", title: "Agar Tum Saath Ho", artist: "Arijit Singh, Alka Yagnik", primaryArtist: "Arijit Singh", artists: ["Arijit Singh", "Alka Yagnik"], album: "Tamasha", ms: 12600000, plays: 56, last: new Date("2026-11-05T01:30:00Z").getTime(), days: { "2026-10-21": { ms: 4200000, plays: 18 }, "2026-11-02": { ms: 4200000, plays: 19 }, "2026-11-05": { ms: 4200000, plays: 19 } } },
      { id: "demo3", title: "Idol", artist: "YOASOBI", primaryArtist: "YOASOBI", artists: ["YOASOBI"], album: "THE BOOK 3", ms: 9900000, plays: 48, last: new Date("2026-11-03T18:45:00Z").getTime(), days: { "2026-10-22": { ms: 3300000, plays: 16 }, "2026-11-03": { ms: 6600000, plays: 32 } } },
      { id: "demo4", title: "The Night We Met", artist: "Lord Huron", primaryArtist: "Lord Huron", artists: ["Lord Huron"], album: "Strange Trails", ms: 8400000, plays: 41, last: new Date("2026-11-04T23:40:00Z").getTime(), days: { "2026-10-25": { ms: 4200000, plays: 20 }, "2026-11-04": { ms: 4200000, plays: 21 } } },
      { id: "demo5", title: "Kun Faya Kun", artist: "A.R. Rahman, Javed Ali, Mohit Chauhan", primaryArtist: "A.R. Rahman", artists: ["A.R. Rahman", "Javed Ali", "Mohit Chauhan"], album: "Rockstar", ms: 7200000, plays: 29, last: new Date("2026-11-05T02:10:00Z").getTime(), days: { "2026-10-28": { ms: 3600000, plays: 14 }, "2026-11-05": { ms: 3600000, plays: 15 } } }
    ];

    const demoMonthly = [];
    demoTracks.forEach(t => {
      const octDays = {};
      const novDays = {};
      let octMs = 0, octPlays = 0, novMs = 0, novPlays = 0;
      for (const [d, v] of Object.entries(t.days)) {
        if (d.startsWith("2026-10")) { octDays[d] = v; octMs += v.ms; octPlays += v.plays; }
        if (d.startsWith("2026-11")) { novDays[d] = v; novMs += v.ms; novPlays += v.plays; }
      }
      if (octMs > 0) demoMonthly.push({ month: "2026-10", trackId: t.id, ms: octMs, plays: octPlays, days: octDays, last: t.last });
      if (novMs > 0) demoMonthly.push({ month: "2026-11", trackId: t.id, ms: novMs, plays: novPlays, days: novDays, last: t.last });
    });

    const dayLedger = {};
    demoTracks.forEach(t => {
      for (const [d, v] of Object.entries(t.days)) {
        if (!dayLedger[d]) dayLedger[d] = { ms: 0, plays: 0 };
        dayLedger[d].ms += v.ms;
        dayLedger[d].plays += v.plays;
      }
    });

    this.masterState = {
      tracks: demoTracks,
      monthly: demoMonthly,
      dayLedger,
      monthLedger: {},
      searchHistory: [],
      artMap: {},
      portraitMap: {},
      watermark: "demo-2026-11-05",
      settings: {},
      audiophile: {}
    };

    PulseAnalytics.clearFilterCache();
    document.getElementById("initial-empty-dropzone")?.classList.add("hidden");
    document.getElementById("main-tab-content-area")?.classList.remove("hidden");
    document.getElementById("demo-mode-banner")?.classList.remove("hidden");
    this.loadAppWithMasterState();
    this.showToast("Demo Archive Loaded", "Explore all tabs or launch Replay '26 Story!", "success");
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
        const filtered = PulseAnalytics.filterState(this.masterState, this.currentTimeframe, false);
        replayVideo.open(this.masterState, filtered, yearLabel);
      }
    };
    const sidebarReplayBtn = document.getElementById("btn-sidebar-replay");
    if (sidebarReplayBtn) sidebarReplayBtn.onclick = triggerReplay;
    const mobileReplayBtn = document.getElementById("btn-mobile-replay");
    if (mobileReplayBtn) mobileReplayBtn.onclick = triggerReplay;

    const mobileMoreBtn = document.getElementById("btn-mobile-more");
    if (mobileMoreBtn) {
      mobileMoreBtn.onclick = () => {
        document.getElementById("btn-sidebar-db")?.click();
      };
    }

    const exploreDemoBtn = document.getElementById("btn-explore-demo");
    if (exploreDemoBtn) {
      exploreDemoBtn.onclick = () => this.loadDemoArchive();
    }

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

    tbody.innerHTML = (this.masterState.syncHistory || []).map(h => `
      <tr style="border-bottom: 1px solid rgba(255,255,255,0.04);">
        <td style="padding:8px 12px;">${new Date(h.uploadedAt).toLocaleDateString()}</td>
        <td style="padding:8px 12px; max-width:140px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${h.fileName}</td>
        <td style="padding:8px 12px; color:var(--accent-crimson);">+${Math.round(h.deltaMsAdded / 60000)}m</td>
        <td style="padding:8px 12px;">+${h.deltaPlaysAdded}</td>
        <td style="padding:8px 12px; font-weight:700;">${h.totalHours}h</td>
      </tr>
    `).join("");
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
      border-left: 4px solid #FA243C;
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
