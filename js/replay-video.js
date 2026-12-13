/**
 * MuStats - Vibrant Spotify Wrapped–Inspired Replay '26 Motion-Graphics Engine
 * - Bold, saturated, color-blocked poster worlds (zero muddy dark voids!)
 * - Continuous kinetic motion at 60fps: sweeping ribbons, scalloped starbursts, echoing marquee type,
 *   beat-reactive scaling, animated waveform bars, floating geometric confetti, & spinning vinyl
 * - Massive high-contrast editorial typography (Plus Jakarta Sans + Space Grotesk)
 * - True object-fit: cover artwork cropping + pixel-exact ellipsis (zero stretching / zero mid-word cuts)
 * - One continuous uninterrupted #1 Anthem soundtrack with seamless 1.5s crossfade loop
 * - Zero per-frame ctx.filter / shadowBlur (pure GPU-fast Canvas 2D)
 */

import { PulseAnalytics } from "./analytics.js";
import { artEngine } from "./art-engine.js";
import { pulsePlayer } from "./player.js";
import { icon } from "./icons.js";
import { generateReplayScript, formatNaturalHour } from "./narrative-engine.js";
import { formatNumber, pluralize } from "./formatters.js";

const SANS = `"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
const DISPLAY = `"Space Grotesk", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
const SERIF_ITALIC = `"Instrument Serif", Georgia, "Times New Roman", serif`;

const SCENES = [
  { id: 0, name: "Intro", start: 0, end: 5, transition: "dissolve" },
  { id: 1, name: "Plays", start: 5, end: 11, transition: "slideUp" },
  { id: 2, name: "Peak Day", start: 11, end: 17, transition: "iris" },
  { id: 3, name: "Genres", start: 17, end: 23, transition: "whip" },
  { id: 4, name: "Chapters", start: 23, end: 29, transition: "zoom" },
  { id: 5, name: "Global", start: 29, end: 35, transition: "slideUp" },
  { id: 6, name: "Pulse", start: 35, end: 41, transition: "whip" },
  { id: 7, name: "Anthem", start: 41, end: 48, transition: "iris" },
  { id: 8, name: "Top 5", start: 48, end: 54, transition: "whip" },
  { id: 9, name: "Artists", start: 54, end: 60, transition: "zoom" },
  { id: 10, name: "After Hours", start: 60, end: 66, transition: "dissolve" },
  { id: 11, name: "Discoveries", start: 66, end: 72, transition: "slideUp" },
  { id: 12, name: "Verdict", start: 72, end: 80, transition: "iris" }
];

const TOTAL_DURATION = 80;
const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS_FULL = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const WEEKDAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];

// Curated tonal accent ramp helper (used cleanly within each scene's single palette)
const WRAPPED_COLORS = ["#FA243C", "#FF5E7E", "#FB7185", "#FDA4AF", "#FFE4E6", "#FFFFFF"];

export class ReplayVideoEngine {
  constructor() {
    this.isOpen = false;
    this.isPlaying = true;
    this.isMuted = false;
    this.currentTime = 0;
    this.lastFrameTs = 0;
    this.frameCount = 0;
    this.rafId = null;

    this.data = null;
    this.script = null;
    this.artCache = new Map();
    this.portraitCache = new Map();
    this.anthemPalette = ["#FF2E63", "#6D28D9", "#FF8A00"];
    this._worldAtlasGeo = null;

    this._grainPatterns = [];
    this._soundtrackIdx = 0;
    this._loopFading = false;
    this._renderScale = 1;
    this._keyHandler = null;
    this._holdTimer = null;
    this._wasHold = false;
    this._activeRecorder = null;
  }

  async open(masterState, filteredState, yearLabel = "2026") {
    this.data = this.prepareReplayData(masterState, filteredState, yearLabel);
    this.isOpen = true;
    this.isPlaying = true;
    this.currentTime = 0;
    this.frameCount = 0;
    this._soundtrackIdx = 0;
    this._loopFading = false;
    this._renderScale = window.innerWidth < 768 ? 0.6667 : 1;

    try { if (pulsePlayer.audio) pulsePlayer.audio.muted = this.isMuted; } catch (_) {}

    document.body.style.overflow = "hidden";
    this.renderPlayerShell();
    this.bindControls();
    this.initGrain();

    // Start single continuous soundtrack synchronously on user gesture
    this.startSoundtrack(0);

    try {
      const [script] = await Promise.race([
        Promise.all([
          generateReplayScript(this.data.metrics),
          this.preloadAssets(),
          document.fonts ? document.fonts.ready : Promise.resolve()
        ]),
        new Promise(res => setTimeout(() => res([null]), 950))
      ]);
      this.script = script || await generateReplayScript(this.data.metrics);
    } catch (_) {
      this.script = await generateReplayScript(this.data.metrics);
    }

    this.extractAnthemColors();
    document.getElementById("rv-preloader")?.classList.add("hidden");
    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
  }

  prepareReplayData(masterState, filteredState, yearLabel) {
    const cleanYear = /^\d{4}$/.test(String(yearLabel)) ? String(yearLabel) : "2026";
    const rankByPlays = PulseAnalytics.prefs.rankBy === "plays";
    const metrics = PulseAnalytics.computeReplayStoryMetrics(masterState, filteredState, cleanYear);
    const surprises = PulseAnalytics.computeReplaySurpriseInsights(masterState, filteredState, cleanYear);
    const songsRes = PulseAnalytics.computeSongsAndAlbums(filteredState);
    const artistsRes = PulseAnalytics.computeArtistLeaderboard(filteredState, null);
    const culturalRes = PulseAnalytics.computeCulturalWorldsAndGraph(filteredState);
    const originsRes = PulseAnalytics.computeArtistOrigins(filteredState);
    const evo = PulseAnalytics.computeDiscoveryEvolution(masterState, filteredState);
    const monthlyYearly = PulseAnalytics.computeMonthlyAndYearly(masterState, filteredState);

    // Exact Dashboard Monthly Horizon series scoped strictly to cleanYear
    let monthlySeries = (monthlyYearly?.monthsSummary || [])
      .filter(r => r?.month && r.month.startsWith(`${cleanYear}-`) && /^\d{4}-\d{2}$/.test(r.month))
      .map(r => {
        const mIdx = parseInt(r.month.slice(5, 7), 10) - 1;
        return {
          month: r.month,
          mIdx,
          initial: MONTHS_SHORT[mIdx]?.[0] || "",
          short: MONTHS_SHORT[mIdx] || r.month,
          full: MONTHS_FULL[mIdx] || r.month,
          hours: parseFloat(r.totalHours) || 0,
          plays: Number(r.plays) || 0
        };
      });

    const monthlyPlays = new Array(12).fill(0);
    const monthlyHours = new Array(12).fill(0);
    monthlySeries.forEach(item => {
      if (item.mIdx >= 0 && item.mIdx < 12) {
        monthlyPlays[item.mIdx] = item.plays;
        monthlyHours[item.mIdx] = item.hours;
      }
    });
    if (monthlySeries.length === 0) {
      monthlySeries = MONTHS_SHORT.map((s, mIdx) => ({
        month: `${cleanYear}-${String(mIdx + 1).padStart(2, "0")}`,
        mIdx,
        initial: s[0],
        short: s,
        full: MONTHS_FULL[mIdx],
        hours: 0,
        plays: 0
      }));
    }

    let peakSeriesIdx = 0;
    let peakVal = -1;
    monthlySeries.forEach((item, idx) => {
      const val = rankByPlays ? item.plays : item.hours;
      if (val > peakVal) { peakVal = val; peakSeriesIdx = idx; }
    });
    const peakItem = monthlySeries[peakSeriesIdx] || monthlySeries[0];
    const peakMIdx = peakItem ? peakItem.mIdx : 0;

    // Weekly Pulse directly from authoritative WeeklyBreakdown (matches Dashboard & Scene 7)
    const weekdayPlays = Array.isArray(metrics.weekdayPlays) ? metrics.weekdayPlays : new Array(7).fill(0);
    const weekdayHours = Array.isArray(metrics.weekdayMs)
      ? metrics.weekdayMs.map(ms => Number(((ms || 0) / 3600000).toFixed(1)))
      : new Array(7).fill(0);
    const weekdayVals = rankByPlays ? weekdayPlays : weekdayHours;
    const peakWIdx = weekdayVals.length ? weekdayVals.indexOf(Math.max(...weekdayVals)) : 0;

    // Biggest Day from authoritative marathonDay (computed from filteredState.dates / dayLedger)
    const md = metrics.marathonDay || {};
    const biggestDay = {
      dateStr: md.rawDate || `${cleanYear}-01-01`,
      formatted: md.date || peakItem.full,
      plays: md.plays || 0,
      mins: md.mins || Math.round(Number(md.hours || 0) * 60),
      hours: Number(md.hours || 0)
    };
    const totalMinutes = metrics.totalMinutes ?? Math.round((metrics.totalHours || 0) * 60);

    // Preserve active ranking preference (Hours vs Plays) from PulseAnalytics
    const top5Songs = (songsRes.topSongs || []).slice(0, 5);
    const top12Songs = (songsRes.topSongs || []).slice(0, 12);
    const topSong = top5Songs[0] || {
      title: metrics.topSong?.title || "Your Anthem",
      artist: metrics.topSong?.artist || "Top Artist",
      plays: metrics.topSong?.plays || 0,
      ms: (metrics.topSong?.hours || 0) * 3600000
    };
    const top5Artists = (artistsRes.leaderboard || []).slice(0, 5);
    const topCountries = (originsRes.countries || [])
      .filter(c => c.country !== "International" && c.country !== "Unknown")
      .slice(0, 5);
    const top5Genres = (culturalRes.culturalDistribution || []).slice(0, 5);

    const activeDays = Math.max(1, metrics.activeDays || 1);
    const avgPlaysPerDay = Math.round((metrics.totalPlays || 0) / activeDays);
    const avgHoursPerDay = Number(((metrics.totalHours || 0) / activeDays).toFixed(1));
    const finishRate = Math.max(0, Math.min(100, Number((100 - Number(metrics.skipRatePct ?? 0)).toFixed(1))));
    const afterHours = surprises?.afterHoursAnthem || null;

    // Discovery vs. Returning summary aligned with Discovery Evolution
    const newUniqueSet = new Set();
    let newPlaysTotal = 0, returningPlaysTotal = 0;
    const discBestMap = new Map();
    const yearEvoMonths = (evo.months || []).filter(mo => !mo.month || mo.month.startsWith(`${cleanYear}-`));
    const statEvoMonths = yearEvoMonths.filter(mo => !mo.isBaseline && mo.totalPlays >= 15);
    const pctPool = statEvoMonths.length > 0 ? statEvoMonths : yearEvoMonths;
    pctPool.forEach(mo => {
      newPlaysTotal += Number(mo.newPlays || 0);
      returningPlaysTotal += Number(mo.returningPlays || 0);
    });
    yearEvoMonths.forEach(mo => {
      (mo.newTracks || []).forEach(tr => {
        const k = tr.id || tr.title;
        newUniqueSet.add(k);
        const cur = discBestMap.get(k) || { ...tr, discPlays: 0 };
        cur.discPlays += Number(tr.monthPlays || tr.plays || 0);
        discBestMap.set(k, cur);
      });
    });
    const newDiscoveriesCount = newUniqueSet.size;
    const totalEvoPlays = newPlaysTotal + returningPlaysTotal;
    const newPlayPct = totalEvoPlays > 0 ? Math.round((newPlaysTotal / totalEvoPlays) * 100) : 0;
    const topDiscoveries = Array.from(discBestMap.values()).sort((a, b) => b.discPlays - a.discPlays).slice(0, 3);
    const uniqueSongs = metrics.uniqueSongs || (songsRes.topSongs || []).length || 0;
    const uniqueArtists = metrics.uniqueArtists || (artistsRes.leaderboard || []).length || 0;
    const uniqueAlbums = metrics.uniqueAlbums || (songsRes.albumShowcase || []).length || 0;

    return {
      yearLabel: cleanYear,
      rankByPlays,
      metrics,
      surprises,
      monthlySeries,
      monthlyPlays,
      monthlyHours,
      peakSeriesIdx,
      monthInitials: MONTHS_SHORT.map(m => m[0]),
      peakMIdx,
      peakMonthShort: peakItem?.short || MONTHS_SHORT[peakMIdx] || "Nov",
      peakMonthName: peakItem?.full || MONTHS_FULL[peakMIdx] || "November",
      peakMonthPlays: peakItem?.plays || 0,
      peakMonthHours: peakItem?.hours || 0,
      weekdayPlays,
      weekdayHours,
      weekdayVals,
      peakWIdx,
      peakWeekdayName: ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][peakWIdx] || metrics.peakDayOfWeek || "Monday",
      biggestDay,
      totalMinutes,
      avgPlaysPerDay,
      avgHoursPerDay,
      finishRate,
      afterHoursTrack: afterHours?.title ? afterHours : (top5Songs[1] || topSong),
      afterHoursIsReal: Boolean(afterHours?.title),
      topSong,
      top5Songs,
      top12Songs,
      top5Artists,
      top5Genres,
      topCountries,
      newDiscoveriesCount,
      newPlayPct,
      returningPlayPct: Math.max(0, 100 - newPlayPct),
      topDiscoveries,
      uniqueSongs,
      uniqueArtists,
      uniqueAlbums,
      soundtrackOptions: [topSong, top5Songs[1] || topSong, top5Songs[2] || topSong],
      artMap: masterState?.artMap || {},
      portraitMap: masterState?.portraitMap || {},
      searchHistory: masterState?.searchHistory || []
    };
  }

  initGrain() {
    this._grainPatterns = [];
    const probe = document.getElementById("rv-canvas")?.getContext("2d");
    for (let k = 0; k < 3; k++) {
      const gc = document.createElement("canvas");
      gc.width = 128; gc.height = 128;
      const gctx = gc.getContext("2d");
      const img = gctx.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 20;
      }
      gctx.putImageData(img, 0, 0);
      if (probe) this._grainPatterns.push(probe.createPattern(gc, "repeat"));
    }
  }

  async startSoundtrack(idx = 0) {
    const opts = this.data?.soundtrackOptions || [];
    const track = opts[idx % Math.max(1, opts.length)] || this.data.topSong;
    this._soundtrackIdx = idx % Math.max(1, opts.length);
    this._loopFading = false;
    const npText = document.getElementById("rv-now-playing-text");
    if (npText) npText.textContent = `${track.title} · ${track.artist}`;
    try {
      await pulsePlayer.playTrackPreview(track, this.data.artMap);
      if (pulsePlayer.audio) {
        pulsePlayer.audio.muted = this.isMuted;
        pulsePlayer.audio.volume = 0.85;
        pulsePlayer.audio.loop = false;
      }
    } catch (_) {}
  }

  updateSeamlessAudioLoop() {
    if (!this.isOpen || !this.isPlaying || this.isMuted) return;
    const audio = pulsePlayer.audio;
    if (!audio || !audio.src || !audio.duration || isNaN(audio.duration)) return;
    const rem = audio.duration - audio.currentTime;
    if (rem <= 1.5 && rem > 0.08) {
      this._loopFading = true;
      audio.volume = Math.max(0.02, (rem / 1.5) * 0.85);
    } else if (rem <= 0.08 || audio.ended) {
      this._loopFading = false;
      audio.currentTime = audio.duration > 10 ? 1.5 : 0;
      audio.volume = 0.05;
      audio.play().catch(() => {});
    } else if (audio.currentTime < 3 && audio.volume < 0.85 && !this._loopFading) {
      audio.volume = Math.min(0.85, audio.volume + 0.03);
    }
  }

  loadSafeImage(url) {
    return new Promise(resolve => {
      if (!url || url.startsWith("data:")) { resolve(null); return; }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async preloadAssets() {
    const tasks = [];
    const seen = new Set();
    const queueTrack = (t) => {
      if (!t) return;
      const k = t.id || t.key || t.title;
      if (!k || seen.has(k)) return;
      seen.add(k);
      const url = artEngine.getTrackArtworkUrl(t, this.data.artMap, null, { size: "hd" });
      tasks.push(this.loadSafeImage(url).then(img => { if (img) this.artCache.set(k, img); }));
    };
    this.data.top12Songs.forEach(queueTrack);
    this.data.topDiscoveries.forEach(queueTrack);
    queueTrack(this.data.afterHoursTrack);
    (this.data.surprises?.eras || []).forEach(e => queueTrack(e.topSong));
    this.data.top5Artists.forEach(a => {
      tasks.push(
        artEngine.getArtistPortrait(a.name, this.data.searchHistory, this.data.portraitMap, a.topTracks)
          .then(url => this.loadSafeImage(url))
          .then(img => { if (img) this.portraitCache.set(a.name, img); })
      );
    });
    if (!this._worldAtlasGeo && typeof d3 !== "undefined" && typeof topojson !== "undefined") {
      tasks.push(
        fetch("./assets/world-110m.json")
          .then(r => r.json())
          .then(atlas => {
            const geo = topojson.feature(atlas, atlas.objects.countries);
            geo.features = geo.features.filter(f => String(f.id) !== "010");
            this._worldAtlasGeo = geo;
          })
          .catch(() => {})
      );
    }
    await Promise.all(tasks);
  }

  extractAnthemColors() {
    const img = this.getArt(this.data.topSong);
    if (!img) return;
    try {
      const c = document.createElement("canvas");
      c.width = 24; c.height = 24;
      const cx = c.getContext("2d");
      cx.drawImage(img, 0, 0, 24, 24);
      const px = cx.getImageData(0, 0, 24, 24).data;
      const samples = [];
      for (let i = 0; i < px.length; i += 48) {
        const r = px[i], g = px[i + 1], b = px[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 48 && lum < 210) samples.push(`rgb(${r},${g},${b})`);
      }
      if (samples.length >= 3) {
        this.anthemPalette = [samples[0], samples[Math.floor(samples.length / 2)], samples[samples.length - 1]];
      }
    } catch (_) {}
  }

  getArt(t) {
    if (!t) return null;
    return this.artCache.get(t.id) || this.artCache.get(t.key) || this.artCache.get(t.title) || null;
  }

  renderPlayerShell() {
    let modal = document.getElementById("wrapped-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "wrapped-modal";
      modal.className = "wrapped-overlay";
      document.body.appendChild(modal);
    }
    const w = Math.round(1080 * this._renderScale);
    const h = Math.round(1920 * this._renderScale);

    modal.innerHTML = `
      <div class="wrapped-ambient-backdrop"></div>
      <div class="wrapped-stage" id="wrapped-stage">
        <canvas id="rv-canvas" width="${w}" height="${h}" class="rv-fullbleed-canvas"></canvas>

        <div class="rv-preloader" id="rv-preloader">
          <div class="rv-preloader-ring"></div>
          <span>Preparing Replay ${this.data.yearLabel}</span>
        </div>

        <div class="rv-top-hud">
          <div class="wrapped-progress-row" id="rv-scrubber-row" style="gap:4px;">
            ${SCENES.map((s, i) => `
              <div class="wrapped-progress-track" data-scene-idx="${i}" title="${s.name}">
                <div class="wrapped-progress-fill" id="rv-bar-${i}"></div>
              </div>
            `).join("")}
          </div>
          <div class="wrapped-topbar">
            <div class="wrapped-brand">
              <span class="wrapped-brand-dot"></span>
              <span>MuStats · Replay ${this.data.yearLabel}</span>
            </div>
            <div class="wrapped-topbar-actions">
              <button class="wrapped-icon-btn" id="rv-playpause-btn" aria-label="Play or Pause">${icon("pause", 14)}</button>
              <button class="wrapped-icon-btn" id="rv-mute-btn" aria-label="Mute or Unmute">${icon("volume", 14)}</button>
              <button class="wrapped-icon-btn" id="rv-restart-btn" aria-label="Restart">${icon("restart", 14)}</button>
              <button class="wrapped-icon-btn" id="rv-close-btn" aria-label="Close">${icon("close", 14)}</button>
            </div>
          </div>
        </div>

        <div class="rv-bottom-hud" id="rv-bottom-hud">
          <div class="rv-now-playing-pill" id="rv-now-playing-pill">
            <div class="wrapped-eq-bars playing" id="rv-eq-bars"><span></span><span></span><span></span></div>
            <span id="rv-now-playing-text">${this.data.topSong.title} · ${this.data.topSong.artist}</span>
            <button class="wrapped-icon-btn" id="rv-cycle-track-btn" title="Switch soundtrack (#1 / #2 / #3)" aria-label="Switch soundtrack" style="width:22px;height:22px;background:transparent;border:none;">${icon("shuffle", 12)}</button>
          </div>
          <div class="rv-export-pills hidden" id="rv-export-pills">
            <button class="story-action-btn primary" id="rv-export-video-btn">
              ${icon("export", 14)} <span id="rv-export-label">Download Video</span>
            </button>
            <button class="story-action-btn" id="rv-export-png-btn">
              ${icon("gallery", 14)} <span>Save Poster PNG</span>
            </button>
            <button class="story-action-btn" id="rv-share-btn" style="flex:0 0 auto; padding:10px 14px;" aria-label="Share">
              ${icon("share", 14)}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  bindControls() {
    const canvas = document.getElementById("rv-canvas");
    document.getElementById("rv-close-btn").onclick = e => { e.stopPropagation(); this.close(); };
    document.getElementById("rv-restart-btn").onclick = e => {
      e.stopPropagation();
      this.currentTime = 0; this.isPlaying = true;
      this.updatePlayPauseIcon();
      this.startSoundtrack(this._soundtrackIdx);
    };
    const togglePause = () => {
      this.isPlaying = !this.isPlaying;
      this.updatePlayPauseIcon();
      if (this.isPlaying) {
        this.lastFrameTs = performance.now();
        try { if (pulsePlayer.audio && !this.isMuted) pulsePlayer.audio.play().catch(() => {}); } catch (_) {}
      } else {
        try { pulsePlayer.audio?.pause(); } catch (_) {}
      }
    };
    document.getElementById("rv-playpause-btn").onclick = e => { e.stopPropagation(); togglePause(); };
    document.getElementById("rv-mute-btn").onclick = e => {
      e.stopPropagation();
      this.isMuted = !this.isMuted;
      document.getElementById("rv-mute-btn").innerHTML = icon(this.isMuted ? "mute" : "volume", 14);
      if (pulsePlayer.audio) {
        pulsePlayer.audio.muted = this.isMuted;
        if (!this.isMuted && this.isPlaying) pulsePlayer.audio.play().catch(() => {});
      }
    };
    document.getElementById("rv-cycle-track-btn")?.addEventListener("click", e => {
      e.stopPropagation();
      this.startSoundtrack(this._soundtrackIdx + 1);
    });
    document.querySelectorAll("#rv-scrubber-row .wrapped-progress-track").forEach(el => {
      el.style.cursor = "pointer";
      el.onclick = e => {
        e.stopPropagation();
        const idx = parseInt(el.getAttribute("data-scene-idx"), 10);
        if (SCENES[idx]) { this.currentTime = SCENES[idx].start; this.isPlaying = true; this.updatePlayPauseIcon(); }
      };
    });
    if (canvas) {
      let sx = 0;
      const startHold = () => {
        this._wasHold = false;
        this._holdTimer = setTimeout(() => {
          this._wasHold = true; this.isPlaying = false;
          this.updatePlayPauseIcon();
          try { pulsePlayer.audio?.pause(); } catch (_) {}
        }, 180);
      };
      const endHold = () => {
        clearTimeout(this._holdTimer);
        if (this._wasHold) {
          this.isPlaying = true; this.lastFrameTs = performance.now();
          this.updatePlayPauseIcon();
          try { if (pulsePlayer.audio && !this.isMuted) pulsePlayer.audio.play().catch(() => {}); } catch (_) {}
        }
      };
      canvas.onmousedown = startHold;
      canvas.onmouseup = endHold;
      canvas.ontouchstart = e => { sx = e.touches[0]?.clientX || 0; startHold(); };
      canvas.ontouchend = e => {
        endHold();
        if (!this._wasHold && e.changedTouches[0]) {
          const dx = e.changedTouches[0].clientX - sx;
          if (Math.abs(dx) > 48) this.jumpScene(dx < 0 ? 1 : -1);
        }
      };
      canvas.onclick = e => {
        if (this._wasHold) return;
        const rect = canvas.getBoundingClientRect();
        this.jumpScene((e.clientX - rect.left) / rect.width < 0.3 ? -1 : 1);
      };
    }
    document.getElementById("rv-export-video-btn").onclick = e => { e.stopPropagation(); this.exportVideo(); };
    document.getElementById("rv-export-png-btn").onclick = e => { e.stopPropagation(); this.exportPng(); };
    document.getElementById("rv-share-btn").onclick = e => { e.stopPropagation(); this.sharePng(); };
    this._keyHandler = e => {
      if (!this.isOpen) return;
      if (e.key === "Escape") this.close();
      else if (e.key === " ") { e.preventDefault(); togglePause(); }
      else if (e.key.toLowerCase() === "m") document.getElementById("rv-mute-btn")?.click();
      else if (e.key === "ArrowRight") this.jumpScene(1);
      else if (e.key === "ArrowLeft") this.jumpScene(-1);
    };
    window.addEventListener("keydown", this._keyHandler);
  }

  jumpScene(delta) {
    const idx = this.getSceneIndex(this.currentTime);
    const next = Math.max(0, Math.min(SCENES.length - 1, idx + delta));
    this.currentTime = SCENES[next].start;
    this.isPlaying = true;
    this.updatePlayPauseIcon();
    this.lastFrameTs = performance.now();
  }

  updatePlayPauseIcon() {
    const btn = document.getElementById("rv-playpause-btn");
    if (btn) btn.innerHTML = icon(this.isPlaying ? "pause" : "play", 14);
    document.getElementById("rv-eq-bars")?.classList.toggle("playing", this.isPlaying);
  }

  getSceneIndex(t) {
    for (let i = SCENES.length - 1; i >= 0; i--) {
      if (t >= SCENES[i].start) return i;
    }
    return 0;
  }

  loop(now) {
    if (!this.isOpen) return;
    const dt = Math.min(0.033, Math.max(0, (now - this.lastFrameTs) / 1000));
    this.lastFrameTs = now;
    if (this.isPlaying) {
      this.currentTime += dt;
      if (this.currentTime >= TOTAL_DURATION) {
        this.currentTime = TOTAL_DURATION; this.isPlaying = false;
        this.updatePlayPauseIcon();
      }
    }
    this.frameCount++;
    const sceneIdx = this.getSceneIndex(this.currentTime);
    SCENES.forEach((s, i) => {
      const bar = document.getElementById(`rv-bar-${i}`);
      if (!bar) return;
      if (i < sceneIdx) bar.style.width = "100%";
      else if (i > sceneIdx) bar.style.width = "0%";
      else bar.style.width = `${Math.min(100, ((this.currentTime - s.start) / (s.end - s.start)) * 100)}%`;
    });
    const isVerdict = sceneIdx === SCENES.length - 1;
    document.getElementById("rv-now-playing-pill")?.classList.toggle("hidden", isVerdict);
    document.getElementById("rv-export-pills")?.classList.toggle("hidden", !isVerdict && this.isPlaying);
    this.updateSeamlessAudioLoop();
    this.renderFrame(this.currentTime);
    this.rafId = requestAnimationFrame(ts => this.loop(ts));
  }

  // =========================================================================
  // KINETIC GRAPHIC PRIMITIVES (WRAPPED MOTION TOOLKIT)
  // =========================================================================

  clamp01(x) { return Math.max(0, Math.min(1, x)); }
  easeOutExpo(t) { const x = this.clamp01(t); return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  easeOutBack(t) { const x = this.clamp01(t); const c1 = 1.70158; return 1 + (c1 + 1) * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
  beatPulse(t, speed = 6.2) { return 1 + 0.025 * Math.pow(0.5 + 0.5 * Math.sin(t * speed), 3); }

  resetPass(ctx) {
    ctx.filter = "none";
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
  }

  setTracking(ctx, val) { if ("letterSpacing" in ctx) ctx.letterSpacing = val; }

  hexToRgba(hex, a) {
    const clean = (hex || "#FF2E63").replace("#", "");
    const num = parseInt(clean.length === 3 ? clean.split("").map(x => x + x).join("") : clean, 16);
    return `rgba(${(num >> 16) & 255},${(num >> 8) & 255},${num & 255},${a})`;
  }

  fitText(ctx, text, maxW, startSize, minSize, stack = DISPLAY, weight = 700) {
    const s = String(text || "");
    let size = startSize;
    ctx.font = `${weight} ${size}px ${stack}`;
    while (size > minSize && ctx.measureText(s).width > maxW) {
      size -= 2;
      ctx.font = `${weight} ${size}px ${stack}`;
    }
    return size;
  }

  truncateText(ctx, text, maxW) {
    const s = String(text || "").trim();
    if (!s || ctx.measureText(s).width <= maxW) return s;
    const ell = "…";
    let lo = 0, hi = s.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(s.slice(0, mid) + ell).width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return s.slice(0, Math.max(1, lo)).trimEnd() + ell;
  }

  // Sweeping bold diagonal wavy ribbons (single harmonized palette)
  drawWaveRibbons(ctx, W, H, t, colors, lineWidth = 88, alpha = 0.85, angle = -0.22) {
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(angle);
    ctx.globalAlpha = alpha;
    colors.forEach((col, i) => {
      const baseY = -620 + i * (lineWidth * 1.45);
      ctx.beginPath();
      for (let x = -1100; x <= 1100; x += 48) {
        const y = baseY + Math.sin(x * 0.0042 + t * 2.2 + i * 0.9) * 58;
        if (x === -1100) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = col;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = "round";
      ctx.stroke();
    });
    ctx.restore();
  }

  // Plump rounded-petal Scallop Seal (editorial stamp badge replacing harsh spiky stars)
  drawScallopSeal(ctx, cx, cy, baseR, lobeAmp, lobes, rot, fillColor, strokeColor = null) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = baseR + Math.abs(Math.cos((lobes * a) / 2)) * lobeAmp;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Sculptural Geometric Emblem: Nested rotating squircles + radial audio equalizer bars (NO bare skinny circle lines!)
  drawSculpturalEmblem(ctx, cx, cy, radius, t, localT, primaryCol, tintCol) {
    const enter = this.easeOutBack(localT / 0.65);
    if (enter <= 0.01) return;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(enter, enter);

    // 1. Soft ambient tonal halo disc behind portrait
    const halo = ctx.createRadialGradient(0, 0, radius * 0.3, 0, 0, radius * 1.65);
    halo.addColorStop(0, this.hexToRgba(primaryCol, 0.34));
    halo.addColorStop(0.6, this.hexToRgba(primaryCol, 0.10));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, radius * 1.65, 0, Math.PI * 2); ctx.fill();

    // 2. Two rotating rounded-square (squircle) geometric frames
    const sq1 = radius * 1.46 * this.beatPulse(t, 4.8);
    ctx.save();
    ctx.rotate(t * 0.16);
    ctx.fillStyle = this.hexToRgba(primaryCol, 0.10);
    ctx.strokeStyle = this.hexToRgba(tintCol, 0.32);
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.roundRect(-sq1 / 2, -sq1 / 2, sq1, sq1, 68); ctx.fill(); ctx.stroke();
    ctx.restore();

    const sq2 = radius * 1.24 * this.beatPulse(t + 0.4, 4.8);
    ctx.save();
    ctx.rotate(Math.PI / 4 - t * 0.12);
    ctx.fillStyle = this.hexToRgba(tintCol, 0.07);
    ctx.strokeStyle = this.hexToRgba(primaryCol, 0.55);
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-sq2 / 2, -sq2 / 2, sq2, sq2, 56); ctx.fill(); ctx.stroke();
    ctx.restore();

    // 3. 36-bar circular audio equalizer spectrum around the frame
    const bars = 36;
    for (let i = 0; i < bars; i++) {
      const a = (i / bars) * Math.PI * 2 + t * 0.18;
      const barEnter = this.clamp01((localT - 0.15 - (i % 12) * 0.025) / 0.35);
      const amp = (14 + 26 * Math.abs(Math.sin(t * 3.8 + i * 0.55))) * barEnter;
      const r0 = radius + 16;
      const r1 = r0 + amp;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.strokeStyle = i % 3 === 0 ? tintCol : this.hexToRgba(primaryCol, 0.78);
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  // Architectural single-palette vector backdrop shapes (arches, halftone, steps, pills)
  drawArchitecturalShapes(ctx, W, H, t, colA, colB, variant = "arches") {
    ctx.save();
    if (variant === "arches") {
      // Bold overlapping tonal quarter-circle arches
      ctx.fillStyle = colA;
      ctx.beginPath(); ctx.arc(0, 0, 560 + Math.sin(t * 0.8) * 18, 0, Math.PI / 2); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(W, H, 620 + Math.cos(t * 0.7) * 20, Math.PI, Math.PI * 1.5); ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = colB;
      ctx.beginPath(); ctx.arc(W, 380, 320, Math.PI * 0.5, Math.PI * 1.5); ctx.closePath(); ctx.fill();
    } else if (variant === "pills") {
      // Drifting architectural tilted stadium pills
      for (let i = 0; i < 6; i++) {
        const px = 140 + (i % 3) * 390 + Math.sin(t * 0.6 + i) * 24;
        const py = 260 + Math.floor(i / 3) * 860 + ((t * 32 * (i % 2 === 0 ? 1 : -1)) % 140);
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(-0.35);
        ctx.fillStyle = i % 2 === 0 ? colA : colB;
        ctx.beginPath(); ctx.roundRect(-140, -52, 280, 104, 52); ctx.fill();
        ctx.restore();
      }
    } else if (variant === "steps") {
      // Subtle angled Bauhaus geometric bands
      ctx.fillStyle = colA;
      for (let i = -2; i < 10; i++) {
        const y = ((i * 250 - t * 50) % (H + 450)) - 220;
        ctx.beginPath();
        ctx.moveTo(-40, y); ctx.lineTo(W + 40, y - 160);
        ctx.lineTo(W + 40, y - 92); ctx.lineTo(-40, y + 68);
        ctx.closePath(); ctx.fill();
      }
    } else if (variant === "squircles") {
      // Concentric soft geometric rounded squares pulsing gently in background
      for (let i = 0; i < 4; i++) {
        const sz = 440 + i * 250 + Math.sin(t * 1.1 - i * 0.6) * 16;
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.rotate((i % 2 === 0 ? 1 : -1) * (0.12 + t * 0.04));
        ctx.strokeStyle = i % 2 === 0 ? colA : colB;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(-sz / 2, -sz / 2, sz, sz, 90); ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  // Rotating geometric starburst (clean subtle background stamp)
  drawStarburst(ctx, cx, cy, outerR, innerR, points, rot, fillColor) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i / (points * 2)) * Math.PI * 2;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.restore();
  }

  // Minimal tonal floating motes (replaces multi-color party confetti!)
  drawConfetti(ctx, W, H, t, colors, count = 12) {
    ctx.save();
    for (let i = 0; i < count; i++) {
      const rx = ((Math.sin(i * 19.31) * 43758.54) % 1 + 1) % 1;
      const x = 60 + rx * (W - 120) + Math.sin(t * 0.9 + i) * 18;
      const y = ((i * 271 + t * (28 + (i % 3) * 10)) % (H + 100)) - 50;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 0.6 + i);
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = 0.28 + 0.14 * Math.sin(t * 2 + i);
      if (i % 2 === 0) {
        ctx.beginPath(); ctx.roundRect(-10, -4, 20, 8, 4); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(0, 0, 5 + (i % 3) * 2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  // True object-fit: cover cropping with crisp poster border
  drawArt(ctx, img, x, y, w, h, r = 24, alpha = 1, label = "M", borderColor = "rgba(255,255,255,0.28)") {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.clip();
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      try {
        const iw = img.naturalWidth, ih = img.naturalHeight;
        const targetRatio = w / h, imgRatio = iw / ih;
        let sx = 0, sy = 0, sw = iw, sh = ih;
        if (imgRatio > targetRatio) { sw = ih * targetRatio; sx = (iw - sw) / 2; }
        else if (imgRatio < targetRatio) { sh = iw / targetRatio; sy = (ih - sh) / 2; }
        ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
      } catch (_) { this.drawFallback(ctx, x, y, w, h, label); }
    } else if (img) {
      try { ctx.drawImage(img, x, y, w, h); } catch (_) { this.drawFallback(ctx, x, y, w, h, label); }
    } else {
      this.drawFallback(ctx, x, y, w, h, label);
    }
    ctx.restore();
    if (borderColor && alpha > 0.1) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
      ctx.strokeStyle = borderColor; ctx.lineWidth = 3; ctx.stroke();
      ctx.restore();
    }
  }

  drawFallback(ctx, x, y, w, h, label = "M") {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, "#6D28D9"); g.addColorStop(1, "#EC4899");
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${Math.round(Math.min(w, h) * 0.36)}px ${DISPLAY}`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(label || "M").slice(0, 2).toUpperCase(), x + w / 2, y + h / 2);
  }

  drawGrain(ctx, W, H) {
    if (!this._grainPatterns.length) return;
    const pat = this._grainPatterns[Math.floor(this.frameCount / 3) % this._grainPatterns.length];
    if (pat) {
      ctx.save(); ctx.globalAlpha = 0.055; ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
  }

  drawPosterHeader(ctx, kicker, headline, sub, localT, fg = "#FFFFFF", kickerColor = "#FFE600", topY = 225) {
    ctx.save();
    this.resetPass(ctx);
    if (kicker) {
      this.setTracking(ctx, "4px");
      this.drawMaskedText(ctx, String(kicker).toUpperCase(), 540, topY, `800 22px ${SANS}`, kickerColor, localT, 0.04, 0.50);
      this.setTracking(ctx, "0px");
    }
    if (headline) {
      const sz = this.fitText(ctx, headline, 920, 78, 40, DISPLAY, 700);
      this.setTracking(ctx, "-2px");
      this.drawMaskedText(ctx, String(headline), 540, topY + 68, `700 ${sz}px ${DISPLAY}`, fg, localT, 0.14, 0.58);
      this.setTracking(ctx, "0px");
    }
    if (sub) {
      const subSz = this.fitText(ctx, sub, 880, 28, 19, SANS, 600);
      const subCol = (fg === "#0A0A0F" || fg === "#09090B") ? "rgba(9,9,11,0.76)" : "rgba(255,255,255,0.88)";
      this.drawMaskedText(ctx, String(sub), 540, topY + 132, `600 ${subSz}px ${SANS}`, subCol, localT, 0.26, 0.55);
    }
    ctx.restore();
  }

  // Smooth Catmull-Rom spline passing EXACTLY through every data point
  traceSmoothSpline(ctx, pts, moveFirst = true) {
    if (pts.length < 2) return;
    if (moveFirst) ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i === 0 ? i : i - 1];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[i + 2 < pts.length ? i + 2 : i + 1];
      ctx.bezierCurveTo(
        p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6,
        p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6,
        p2.x, p2.y
      );
    }
  }

  // Open editorial leaderboard row (zero heavy boxes, staggered element reveals, sharp contrast)
  drawBoldRow(ctx, y, rank, img, title, sub, valStr, barPct, barCol, fg, p, rankCol = null) {
    const anim = this.easeOutExpo(p);
    if (anim <= 0.01) return;
    const padX = 82;
    const isLightBg = fg === "#0A0A0F" || fg === "#09090B";
    ctx.save();
    this.resetPass(ctx);
    ctx.globalAlpha = this.clamp01(anim * 1.4);
    let x = padX + (1 - anim) * 56;
    if (rank !== null) {
      const rPop = this.easeOutBack(Math.min(1, p * 1.35));
      ctx.save();
      ctx.translate(x + 18, y + 48);
      ctx.scale(rPop, rPop);
      ctx.fillStyle = rankCol || (rank === 1 ? barCol : (isLightBg ? "rgba(10,10,15,0.48)" : "rgba(255,255,255,0.58)"));
      ctx.font = `800 36px ${DISPLAY}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(rank), 0, 0);
      ctx.restore();
      x += 58;
    }
    if (img !== undefined) {
      const artRadius = rank === null ? 18 : 22;
      const imgPop = this.easeOutBack(Math.min(1, p * 1.25));
      ctx.save();
      ctx.translate(x + 44, y + 48);
      ctx.scale(0.86 + 0.14 * imgPop, 0.86 + 0.14 * imgPop);
      this.drawArt(ctx, img, -44, -44, 88, 88, artRadius, 1, title, isLightBg ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.28)");
      ctx.restore();
      x += 112;
    }
    const rightW = 216;
    const maxTextW = (1080 - padX - rightW - 24) - x;
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = fg; ctx.font = `800 31px ${SANS}`;
    ctx.fillText(this.truncateText(ctx, title, maxTextW), x, sub ? y + 32 : y + 48);
    if (sub) {
      ctx.fillStyle = isLightBg ? "rgba(10,10,15,0.72)" : "rgba(255,255,255,0.76)";
      ctx.font = `600 22px ${SANS}`;
      ctx.fillText(this.truncateText(ctx, sub, maxTextW), x, y + 66);
    }
    ctx.textAlign = "right";
    ctx.fillStyle = fg; ctx.font = `800 29px ${DISPLAY}`;
    ctx.fillText(valStr, 1080 - padX, y + 34);
    const bx = 1080 - padX - rightW, by = y + 62;
    ctx.fillStyle = isLightBg ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.14)";
    ctx.beginPath(); ctx.roundRect(bx, by, rightW, 10, 5); ctx.fill();
    ctx.fillStyle = barCol;
    ctx.beginPath(); ctx.roundRect(bx, by, Math.max(10, rightW * this.clamp01(barPct) * anim), 10, 5); ctx.fill();
    ctx.fillStyle = isLightBg ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.12)";
    ctx.fillRect(padX, y + 114, 1080 - padX * 2, 1.5);
    ctx.restore();
  }

  // =========================================================================
  // 12 VIBRANT WRAPPED-STYLE SCENES
  // =========================================================================

  // Masked After-Effects style baseline text reveal (clips cleanly to line rect!)
  drawMaskedText(ctx, text, x, y, font, color, localT, delay = 0, dur = 0.55, align = "center", outP = 0) {
    const inP = this.easeOutExpo((localT - delay) / dur);
    if (inP <= 0.01 && outP <= 0.01) return;
    ctx.save();
    ctx.font = font;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    const pxMatch = font.match(/(\d+(?:\.\d+)?)px/);
    const fh = (pxMatch ? parseFloat(pxMatch[1]) : 48) * 1.38;
    ctx.beginPath();
    ctx.rect(0, y - fh / 2, 1080, fh);
    ctx.clip();
    const yOff = (1 - inP) * fh - outP * fh * 0.9;
    ctx.globalAlpha = this.clamp01(inP * 1.4) * (1 - outP * 0.9);
    ctx.fillStyle = color;
    ctx.fillText(String(text || ""), x, y + yOff);
    ctx.restore();
  }

  easeInOutCubic(t) {
    const x = this.clamp01(t);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  // True 2-scene dual-pass compositor: renders BOTH outgoing & incoming scenes
  // with portal iris, whip-pan, zoom-through, and diagonal curtain transitions!
  renderSceneByIndex(ctx, idx, W, H, t, localT, d, m) {
    ctx.save();
    this.resetPass(ctx);
    // Subtle continuous Ken Burns camera breath so NO frame ever feels frozen
    const scDur = SCENES[idx].end - SCENES[idx].start;
    const camZoom = 1 + 0.035 * this.clamp01(localT / scDur);
    ctx.translate(W / 2, H / 2);
    ctx.scale(camZoom, camZoom);
    ctx.translate(-W / 2, -H / 2);

    switch (idx) {
      case 0: this.scene1Intro(ctx, W, H, t, localT, d, m); break;
      case 1: this.scene2Plays(ctx, W, H, t, localT, d, m); break;
      case 2: this.scene3PeakDay(ctx, W, H, t, localT, d, m); break;
      case 3: this.scene4Genres(ctx, W, H, t, localT, d); break;
      case 4: this.scene5Chapters(ctx, W, H, t, localT, d); break;
      case 5: this.scene6Global(ctx, W, H, t, localT, d); break;
      case 6: this.scene7Pulse(ctx, W, H, t, localT, d, m); break;
      case 7: this.scene8Anthem(ctx, W, H, t, localT, d); break;
      case 8: this.scene9Top5Songs(ctx, W, H, t, localT, d); break;
      case 9: this.scene10Top5Artists(ctx, W, H, t, localT, d); break;
      case 10: this.scene11AfterHours(ctx, W, H, t, localT, d); break;
      case 11: this.scene12Discoveries(ctx, W, H, t, localT, d); break;
      default: this.scene13Verdict(ctx, W, H, t, localT, d, m); break;
    }
    ctx.restore();
  }

  renderFrame(t, forceFull = false) {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas || !this.data) return;
    const ctx = canvas.getContext("2d");
    const W = 1080, H = 1920;
    const idx = this.getSceneIndex(t);
    const sc = SCENES[idx];
    const localT = Math.max(0, t - sc.start);
    const d = this.data, m = d.metrics;
    const TRANS_DUR = 0.62;

    ctx.save();
    if (!forceFull && this._renderScale !== 1) ctx.scale(this._renderScale, this._renderScale);
    this.resetPass(ctx);

    if (idx > 0 && localT < TRANS_DUR) {
      const prevIdx = idx - 1;
      const prevLocalT = t - SCENES[prevIdx].start;
      const rawP = this.clamp01(localT / TRANS_DUR);
      const tp = this.easeInOutCubic(rawP);

      // 1. Outgoing scene (continues animating smoothly as it exits!)
      ctx.save();
      if (sc.transition === "whip") {
        ctx.translate(-tp * W * 0.45, 0);
        ctx.globalAlpha = 1 - tp * 0.25;
      } else if (sc.transition === "slideUp") {
        ctx.translate(0, -tp * H * 0.22);
      } else if (sc.transition === "zoom") {
        const zs = 1 + tp * 0.55;
        ctx.translate(W / 2, H / 2); ctx.scale(zs, zs); ctx.translate(-W / 2, -H / 2);
      }
      this.renderSceneByIndex(ctx, prevIdx, W, H, t, prevLocalT, d, m);
      ctx.restore();

      // 2. Incoming scene (masked portal / diagonal ribbon / whip-pan handoff!)
      ctx.save();
      if (sc.transition === "whip") {
        ctx.translate((1 - tp) * W, 0);
        this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
      } else if (sc.transition === "slideUp") {
        ctx.translate(0, (1 - tp) * H);
        this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
      } else if (sc.transition === "iris") {
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.62 * tp, 0, Math.PI * 2);
        ctx.clip();
        this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
      } else if (sc.transition === "zoom") {
        ctx.globalAlpha = tp;
        const zs = 0.78 + 0.22 * tp;
        ctx.translate(W / 2, H / 2); ctx.scale(zs, zs); ctx.translate(-W / 2, -H / 2);
        this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
      } else {
        // Bold diagonal curtain wipe
        const edgeX = -420 + tp * (W + 840);
        ctx.beginPath();
        ctx.moveTo(-100, -100);
        ctx.lineTo(edgeX + 260, -100);
        ctx.lineTo(edgeX - 260, H + 100);
        ctx.lineTo(-100, H + 100);
        ctx.closePath();
        ctx.clip();
        this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
      }
      ctx.restore();
    } else {
      this.renderSceneByIndex(ctx, idx, W, H, t, localT, d, m);
    }

    this.drawGrain(ctx, W, H);
    ctx.restore();
  }

  // SCENE 1: Bold Apple Crimson Poster — Rotating Squircles + Scallop Seal + Staggered Digit Pop
  scene1Intro(ctx, W, H, t, localT, d, m) {
    ctx.fillStyle = "#FA243C"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(10,10,15,0.12)", "rgba(255,247,237,0.10)", "squircles");
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(10,10,15,0.14)", "rgba(255,255,255,0.08)", "arches");

    // Orbiting album thumbnails locked cleanly to outer halo with staggered scale-in
    const thumbs = d.top12Songs || [];
    for (let i = 0; i < Math.min(6, thumbs.length); i++) {
      const ang = (i / 6) * Math.PI * 2 + t * 0.18;
      const rx = 435, ry = 690;
      const tx = W / 2 + Math.cos(ang) * rx;
      const ty = H / 2 + Math.sin(ang) * ry;
      const pop = this.easeOutBack((localT - 0.12 - i * 0.07) / 0.5);
      if (pop > 0.01) {
        ctx.save(); ctx.translate(tx, ty); ctx.rotate(Math.sin(t + i) * 0.10); ctx.scale(pop, pop);
        this.drawArt(ctx, this.getArt(thumbs[i]), -58, -58, 116, 116, 22, 0.88, thumbs[i].title, "#FFF7ED");
        ctx.restore();
      }
    }

    const sealPop = this.easeOutBack(localT / 0.58);
    this.drawScallopSeal(ctx, W / 2, H / 2 - 18, 355 * this.clamp01(sealPop) * this.beatPulse(t, 5.2), 34, 14, t * 0.22, "#09090B", "rgba(255,247,237,0.22)");

    ctx.save();
    this.resetPass(ctx);
    const profileName = (typeof window !== "undefined" && window.__mustatsSettings?.profile?.name || "").trim();
    const kickerText = profileName ? `${profileName.slice(0, 18).toUpperCase()}'S YEAR IN SOUND` : "YOUR YEAR IN SOUND";
    this.setTracking(ctx, "6px");
    this.drawMaskedText(ctx, kickerText, W / 2, H / 2 - 168, `800 24px ${SANS}`, "#FFE4E6", localT, 0.10, 0.42);
    this.setTracking(ctx, "-4px");
    this.drawMaskedText(ctx, "REPLAY", W / 2, H / 2 - 52, `700 132px ${DISPLAY}`, "#FFFFFF", localT, 0.22, 0.48);

    const digits = String(d.yearLabel || "2026").split("");
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `700 152px ${DISPLAY}`;
    digits.forEach((ch, i) => {
      const dp = this.easeOutBack((localT - 0.36 - i * 0.08) / 0.46);
      if (dp <= 0.01) return;
      const dx = W / 2 + (i - (digits.length - 1) / 2) * 92;
      ctx.save(); ctx.translate(dx, H / 2 + 86); ctx.scale(dp, dp); ctx.globalAlpha = this.clamp01(dp);
      ctx.fillStyle = "#FA243C"; ctx.fillText(ch, 0, 0);
      ctx.restore();
    });

    this.setTracking(ctx, "0px");
    this.drawMaskedText(ctx, `${formatNumber(m.totalPlays)} plays · Let's rewind.`, W / 2, H / 2 + 195, `600 27px ${SANS}`, "rgba(255,255,255,0.88)", localT, 0.72, 0.45);
    ctx.restore();
  }

  // SCENE 2: Crisp Electric Lime & Obsidian Ink — Rolling Odometer + Left-to-Right Tracing Curve
  scene2Plays(ctx, W, H, t, localT, d, m) {
    ctx.fillStyle = "#D9F99D"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(15,23,42,0.06)", "rgba(22,163,74,0.08)", "steps");

    const p = this.easeOutExpo(localT / 1.15);
    const pulse = this.beatPulse(t, 5);
    ctx.save();
    this.resetPass(ctx);
    this.setTracking(ctx, "4px");
    this.drawMaskedText(ctx, "YOU REALLY PRESSED PLAY", W / 2, 310, `800 24px ${SANS}`, "#166534", localT, 0.05, 0.42);
    this.setTracking(ctx, "-5px");

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.save(); ctx.translate(W / 2, 465); ctx.scale(pulse, pulse);
    ctx.fillStyle = "#09090B"; ctx.font = `700 176px ${DISPLAY}`;
    ctx.fillText(formatNumber(Math.round(m.totalPlays * p)), 0, 0);
    ctx.restore();
    this.setTracking(ctx, "0px");
    this.drawMaskedText(ctx, `${formatNumber(d.totalMinutes || Math.round(m.totalHours * 60))} mins · ${formatNumber(m.totalHours)} hrs · ${m.activeDaysPct}% of ${d.yearLabel}`, W / 2, 595, `700 29px ${SANS}`, "rgba(9,9,11,0.82)", localT, 0.32, 0.46);

    const cardSlide = (1 - this.easeOutExpo((localT - 0.14) / 0.56)) * 110;
    const cx = 72, cy = 720 + cardSlide, cw = W - 144, ch = 680;
    ctx.fillStyle = "#09090B";
    ctx.beginPath(); ctx.roundRect(cx, cy, cw, ch, 38); ctx.fill();

    const series = d.monthlySeries && d.monthlySeries.length ? d.monthlySeries : [{ initial: "J", short: "Jan", hours: 0, plays: 0 }];
    const vals = series.map(item => d.rankByPlays ? item.plays : item.hours);
    const maxVal = Math.max(1, ...vals);
    const gx0 = cx + 64, gx1 = cx + cw - 64, gyBase = cy + 540, gh = 340;
    const denom = Math.max(1, series.length - 1);
    const pts = vals.map((v, i) => {
      const mP = this.easeOutBack((localT - 0.28 - i * 0.06) / 0.52);
      const rawY = gyBase - (v / maxVal) * gh * this.clamp01(mP);
      return { x: series.length === 1 ? (gx0 + gx1) / 2 : gx0 + (i / denom) * (gx1 - gx0), y: Math.min(gyBase, Math.max(gyBase - gh, rawY)) };
    });

    ctx.fillStyle = "rgba(255,255,255,0.58)"; ctx.font = `700 22px ${SANS}`;
    ctx.textAlign = "left";
    ctx.fillText(d.rankByPlays ? "YOUR YEAR IN MOTION · PLAYS" : "YOUR YEAR IN MOTION · HOURS", gx0, cy + 74);

    ctx.strokeStyle = "rgba(255,255,255,0.07)"; ctx.lineWidth = 1.5;
    for (let k = 0; k <= 3; k++) {
      const gy = gyBase - (k / 3) * gh;
      ctx.beginPath(); ctx.moveTo(gx0, gy); ctx.lineTo(gx1, gy); ctx.stroke();
    }

    if (pts.length >= 2) {
      const traceW = this.easeOutExpo((localT - 0.24) / 1.25) * (gx1 - gx0 + 40);
      ctx.save();
      ctx.beginPath(); ctx.rect(gx0 - 14, cy + 100, traceW, gyBase - (cy + 100)); ctx.clip();

      ctx.beginPath();
      ctx.moveTo(pts[0].x, gyBase); ctx.lineTo(pts[0].x, pts[0].y);
      this.traceSmoothSpline(ctx, pts, false);
      ctx.lineTo(pts[pts.length - 1].x, gyBase); ctx.closePath();
      const fg = ctx.createLinearGradient(0, gyBase - gh, 0, gyBase);
      fg.addColorStop(0, "rgba(190,242,100,0.45)"); fg.addColorStop(1, "rgba(190,242,100,0.02)");
      ctx.fillStyle = fg; ctx.fill();

      ctx.beginPath(); this.traceSmoothSpline(ctx, pts, true);
      ctx.strokeStyle = "#BEF264"; ctx.lineWidth = 8; ctx.lineCap = "round"; ctx.stroke();
      ctx.restore();
    } else if (pts.length === 1) {
      ctx.beginPath(); ctx.moveTo(pts[0].x, gyBase); ctx.lineTo(pts[0].x, pts[0].y);
      ctx.strokeStyle = "#BEF264"; ctx.lineWidth = 14; ctx.lineCap = "round"; ctx.stroke();
    }

    const pkIdx = Math.min(pts.length - 1, Math.max(0, d.peakSeriesIdx || 0));
    const pk = pts[pkIdx];
    const pkPop = this.easeOutBack((localT - 1.05) / 0.46);
    if (pk && pkPop > 0.01) {
      ctx.save(); ctx.globalAlpha = this.clamp01(pkPop);
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = "rgba(217,249,157,0.45)"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pk.x, pk.y); ctx.lineTo(pk.x, gyBase); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(pk.x, pk.y, 18 * pkPop, 0, Math.PI * 2); ctx.fillStyle = "#D9F99D"; ctx.fill();
      ctx.beginPath(); ctx.arc(pk.x, pk.y, 8 * pkPop, 0, Math.PI * 2); ctx.fillStyle = "#09090B"; ctx.fill();
      const peakBadgeVal = d.rankByPlays ? formatNumber(d.peakMonthPlays) : `${d.peakMonthHours}h`;
      const badge = `${d.peakMonthShort.toUpperCase()} · ${peakBadgeVal}`;
      ctx.font = `800 22px ${DISPLAY}`;
      const bw = ctx.measureText(badge).width + 36;
      const bx = Math.max(gx0 + bw / 2, Math.min(gx1 - bw / 2, pk.x));
      ctx.save(); ctx.translate(bx, pk.y - 52); ctx.scale(pkPop, pkPop);
      ctx.fillStyle = "#D9F99D";
      ctx.beginPath(); ctx.roundRect(-bw / 2, -22, bw, 44, 22); ctx.fill();
      ctx.fillStyle = "#09090B"; ctx.textAlign = "center"; ctx.fillText(badge, 0, 0);
      ctx.restore(); ctx.restore();
    }

    ctx.textAlign = "center";
    series.forEach((item, i) => {
      if (!pts[i]) return;
      ctx.fillStyle = i === pkIdx ? "#D9F99D" : "rgba(255,255,255,0.58)";
      ctx.font = `700 22px ${SANS}`;
      ctx.fillText(item.initial, pts[i].x, gyBase + 46);
    });
    ctx.restore();
  }

  // SCENE 3: Bold Vermilion Poster — Plump Scallop Seal + Marquee Kinetic Type + Open Loop Spotlight
  scene3PeakDay(ctx, W, H, t, localT, d, m) {
    ctx.fillStyle = "#FF4D29"; ctx.fillRect(0, 0, W, H);
    const bd = d.biggestDay;
    const marDate = String(bd?.formatted || m.marathonDay?.date || d.peakMonthName).toUpperCase();

    ctx.save();
    ctx.font = `800 154px ${DISPLAY}`;
    ctx.fillStyle = "rgba(9,9,11,0.10)";
    for (let i = 0; i < 9; i++) {
      const off = (i % 2 === 0 ? 1 : -1) * ((t * 68) % 400);
      ctx.fillText(`${marDate} · ${marDate} · ${marDate}`, -300 + off, 180 + i * 210);
    }
    ctx.restore();

    const p = this.easeOutBack((localT - 0.08) / 0.58);
    const mins = bd?.mins || Math.round(Number(m.marathonDay?.hours || 6.5) * 60);
    const hrs = bd?.hours || Number(m.marathonDay?.hours || 6.5);
    const loopRec = m.loopRecord || { count: 0, date: marDate, song: d.topSong?.title || "your anthem" };
    this.drawPosterHeader(ctx, "BIGGEST LISTENING DAY", marDate, "You couldn't stop hitting replay", localT, "#FFFFFF", "#FEF3C7", 245);

    const cx = W / 2, cy = 830;
    const sScale = this.clamp01(p);
    this.drawScallopSeal(ctx, cx, cy, 268 * sScale * this.beatPulse(t, 5.5), 36, 12, t * 0.32, "#09090B", "#FEF3C7");
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(0.6 + 0.4 * p, 0.6 + 0.4 * p);
    ctx.globalAlpha = this.clamp01(p * 1.4);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#FEF3C7"; ctx.font = `700 128px ${DISPLAY}`;
    ctx.fillText(formatNumber(Math.round(mins * this.easeOutExpo(localT / 0.85))), 0, -28);
    ctx.fillStyle = "#FFFFFF"; ctx.font = `800 28px ${SANS}`;
    ctx.fillText(`MINUTES · ${hrs.toFixed(1)} HRS`, 0, 56);
    if (bd?.plays) {
      ctx.fillStyle = "#FF8A65"; ctx.font = `700 22px ${DISPLAY}`;
      ctx.fillText(`${formatNumber(bd.plays)} PLAYS THAT DAY`, 0, 96);
    }
    ctx.restore();

    // Open cream spotlight strip sliding up (harmonized with Vermilion + Obsidian)
    const cardP = this.easeOutExpo((localT - 0.48) / 0.55);
    const cardY = 1275 + (1 - cardP) * 120;
    ctx.save();
    ctx.globalAlpha = this.clamp01(cardP);
    ctx.fillStyle = "#09090B";
    ctx.beginPath(); ctx.roundRect(84, cardY, W - 168, 176, 36); ctx.fill();

    const loopTrack = d.top5Songs.find(s => s.title === loopRec.song) || d.topSong;
    this.drawArt(ctx, this.getArt(loopTrack), 112, cardY + 28, 120, 120, 22, cardP, loopTrack?.title || "M", "#FEF3C7");
    ctx.textAlign = "left"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#FF8A65"; ctx.font = `800 20px ${SANS}`;
    this.setTracking(ctx, "3px");
    ctx.fillText("BIGGEST SINGLE-DAY LOOP", 260, cardY + 62);
    this.setTracking(ctx, "0px");
    ctx.fillStyle = "#FEF3C7"; ctx.font = `700 32px ${DISPLAY}`;
    ctx.fillText(this.truncateText(ctx, `${formatNumber(loopRec.count || 0)}× · ${loopRec.song || d.topSong.title}`, W - 372), 260, cardY + 112);
    ctx.restore();
  }

  // SCENE 4: Royal Deep Cobalt — Monochromatic Cobalt/Sky Discs + Architectural Arches + Open Bars
  scene4Genres(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#172554"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(56,189,248,0.08)", "rgba(255,255,255,0.05)", "arches");

    const genres = d.top5Genres.length ? d.top5Genres : [{ name: "Pop", percent: 100 }];
    this.drawPosterHeader(ctx, "YOUR SOUND WORLD", genres[0]?.name || "Your Vibe", `${genres[0]?.percent || 100}% of everything you played`, localT, "#FFFFFF", "#7DD3FC", 225);

    const cobaltScale = [
      { cx: 400, cy: 735, r: 192, col: "#38BDF8", fg: "#09090B" },
      { cx: 720, cy: 665, r: 146, col: "#DBEAFE", fg: "#09090B" },
      { cx: 705, cy: 955, r: 112, col: "#2563EB", fg: "#FFFFFF" },
      { cx: 345, cy: 995, r: 88, col: "#1D4ED8", fg: "#FFFFFF" },
      { cx: 525, cy: 1065, r: 70, col: "#0EA5E9", fg: "#09090B" }
    ];
    genres.slice(0, 5).forEach((gen, i) => {
      const s = cobaltScale[i];
      const p = this.easeOutBack((localT - 0.12 - i * 0.11) / 0.52);
      if (p <= 0.01) return;
      const bx = s.cx + Math.sin(t * 1.4 + i * 1.7) * 14;
      const by = s.cy + Math.cos(t * 1.1 + i * 1.3) * 14;
      const r = Math.max(2, s.r * p * this.beatPulse(t + i * 0.4, 4.8));
      ctx.save();
      ctx.globalAlpha = this.clamp01(p * 1.4);
      ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2);
      ctx.fillStyle = s.col; ctx.fill();
      ctx.strokeStyle = "#172554"; ctx.lineWidth = 6; ctx.stroke();
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = s.fg; ctx.font = `700 ${Math.round(r * 0.36)}px ${DISPLAY}`;
      ctx.fillText(`${gen.percent}%`, bx, by - (r > 95 ? 12 : 0));
      if (r > 95) {
        ctx.font = `700 18px ${SANS}`;
        ctx.fillText(this.truncateText(ctx, gen.name, r * 1.55), bx, by + 26);
      }
      ctx.restore();
    });

    const barTones = ["#38BDF8", "#7DD3FC", "#BAE6FD", "#60A5FA"];
    genres.slice(0, 4).forEach((gen, i) => {
      this.drawBoldRow(ctx, 1190 + i * 124, null, undefined, gen.name, null, `${gen.percent}%`, (gen.percent || 0) / 100, barTones[i], "#FFFFFF", (localT - 0.35 - i * 0.11) / 0.52);
    });
  }

  // SCENE 5: Editorial Warm Canary — Tilted 3D Flipping Chapter Sleeves
  scene5Chapters(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#FDE047"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(9,9,11,0.055)", "rgba(255,255,255,0.22)", "pills");

    const peakStat = d.rankByPlays ? `${formatNumber(d.peakMonthPlays)} plays in one month` : `${formatNumber(d.peakMonthHours)} hrs in one month`;
    this.drawPosterHeader(ctx, "FOUR CHAPTERS", `${d.peakMonthName} hit hardest`, peakStat, localT, "#09090B", "#09090B", 265);

    const eras = (d.surprises?.eras || []).slice(0, 4);
    if (!eras.length) {
      ctx.textAlign = "center"; ctx.fillStyle = "#09090B"; ctx.font = `700 32px ${SANS}`;
      ctx.fillText("More listening unlocks your 4 chapters", W / 2, 920);
      return;
    }
    const sz = 290;
    eras.forEach((era, i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const cx = 305 + col * 470, cy = 695 + row * 485;
      const delay = 0.16 + i * 0.15;
      const pop = this.easeOutBack((localT - delay) / 0.55);
      if (pop <= 0.01) return;
      const flipX = 0.25 + 0.75 * this.easeOutExpo((localT - delay) / 0.45);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i % 2 === 0 ? -0.025 : 0.025) + Math.sin(t * 1.6 + i) * 0.012);
      ctx.scale(flipX * (0.88 + 0.12 * pop), 0.88 + 0.12 * pop);
      ctx.globalAlpha = this.clamp01(pop);
      this.drawArt(ctx, this.getArt(era.topSong), -sz / 2, -sz / 2, sz, sz, 28, 1, era.topArtist || "M", "#09090B");
      ctx.fillStyle = "#09090B";
      ctx.beginPath(); ctx.roundRect(-sz / 2 + 14, -sz / 2 + 14, 134, 38, 19); ctx.fill();
      ctx.fillStyle = "#FDE047"; ctx.font = `800 18px ${DISPLAY}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(era.monthsLabel || `Q${i + 1}`).toUpperCase(), -sz / 2 + 81, -sz / 2 + 33);
      ctx.fillStyle = "#09090B"; ctx.font = `800 26px ${SANS}`;
      ctx.fillText(this.truncateText(ctx, era.topSong?.title || era.topArtist || "—", 360), 0, sz / 2 + 38);
      const eraStat = d.rankByPlays ? `${formatNumber(era.plays || 0)} plays` : `${era.hours || 0} hrs`;
      ctx.fillStyle = "rgba(9,9,11,0.72)"; ctx.font = `700 22px ${DISPLAY}`;
      ctx.fillText(eraStat, 0, sz / 2 + 72);
      ctx.restore();
    });
  }

  // SCENE 6: Deep Teal Slate & Seafoam Mint — Cohesive Monochrome Country Map + Sonar Pulses
  scene6Global(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#071E22"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(45,212,191,0.06)", "rgba(255,255,255,0.03)", "arches");

    const countries = d.topCountries;
    const mintShades = ["#5EEAD4", "#2DD4BF", "#14B8A6", "#0D9488", "#99F6E4", "#CCFBF1"];
    const isoLookup = { India: "356", "United States": "840", Japan: "392", "South Korea": "410", "United Kingdom": "826", Canada: "124", Germany: "276" };
    const centroidMap = new Map();
    if (this._worldAtlasGeo && typeof d3 !== "undefined") {
      const projection = d3.geoNaturalEarth1().fitExtent([[36, 440], [W - 36, 1020]], this._worldAtlasGeo);
      const geoPath = d3.geoPath(projection, ctx);
      const isoToC = new Map();
      countries.forEach((c, i) => { if (isoLookup[c.country]) isoToC.set(isoLookup[c.country], { ...c, cCol: mintShades[i % mintShades.length] }); });
      this._worldAtlasGeo.features.forEach(feat => {
        const hit = isoToC.get(String(feat.id).padStart(3, "0"));
        ctx.beginPath(); geoPath(feat);
        if (hit) {
          ctx.fillStyle = hit.cCol; ctx.fill();
          ctx.strokeStyle = "#F0FDFA"; ctx.lineWidth = 1.6; ctx.stroke();
          const cent = geoPath.centroid(feat);
          if (cent && !isNaN(cent[0])) centroidMap.set(hit.country, { x: cent[0], y: cent[1], col: hit.cCol });
        } else {
          ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,0.16)"; ctx.lineWidth = 0.8; ctx.stroke();
        }
      });
    }
    countries.forEach((c, i) => {
      const pt = centroidMap.get(c.country);
      if (!pt) return;
      for (let r = 0; r < 3; r++) {
        const prog = ((t * 0.55 + r * 0.33 + i * 0.14) % 1);
        ctx.beginPath(); ctx.arc(pt.x, pt.y, 14 + prog * 72, 0, Math.PI * 2);
        ctx.strokeStyle = this.hexToRgba(pt.col, (1 - prog) * 0.65); ctx.lineWidth = 2.5; ctx.stroke();
      }
    });
    this.drawPosterHeader(ctx, "YOUR SOUND PASSPORT", pluralize(countries.length || 1, "country", "countries"), `Led by ${countries[0]?.country || "Global"} (${countries[0]?.percent || 100}%)`, localT, "#FFFFFF", "#5EEAD4", 225);
    countries.slice(0, 4).forEach((c, i) => {
      this.drawBoldRow(ctx, 1085 + i * 130, null, undefined, c.country, pluralize(c.artistCount || 0, "artist"), `${c.percent}%`, (c.percent || 0) / 100, mintShades[i % mintShades.length], "#FFFFFF", (localT - 0.12 - i * 0.09) / 0.52);
    });
  }

  // SCENE 7: Deep Obsidian Slate & Soft Lavender — Domino Equalizer Bars + Staggered Stat Trio
  scene7Pulse(ctx, W, H, t, localT, d, m) {
    ctx.fillStyle = "#18122B"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(167,139,250,0.08)", "rgba(255,255,255,0.04)", "squircles");
    this.drawPosterHeader(ctx, "YOUR WEEKLY PULSE", `${d.peakWeekdayName}s hit hardest`, `${formatNumber(d.avgPlaysPerDay)} plays on an average day`, localT, "#FFFFFF", "#C4B5FD", 230);

    const wp = d.weekdayVals || d.weekdayPlays;
    const maxW = Math.max(1, ...wp);
    const baseY = 1090, chartH = 420, barW = 92, gap = 24;
    const startX = (W - (7 * barW + 6 * gap)) / 2;
    wp.forEach((v, i) => {
      const p = this.easeOutBack((localT - 0.10 - i * 0.08) / 0.50);
      const countP = this.easeOutExpo((localT - 0.10 - i * 0.08) / 0.68);
      const wave = 1 + 0.03 * Math.sin(t * 4.5 + i * 0.7);
      const rawH = v > 0 ? Math.max(54, (v / maxW) * chartH) : 36;
      const bh = rawH * this.clamp01(p) * wave;
      const bx = startX + i * (barW + gap);
      const isPeak = i === d.peakWIdx && v > 0;
      ctx.fillStyle = isPeak ? "#C4B5FD" : "rgba(255,255,255,0.14)";
      ctx.beginPath(); ctx.roundRect(bx, baseY - bh, barW, bh, 24); ctx.fill();
      if (v > 0 && countP > 0.05) {
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillStyle = isPeak ? "#EDE9FE" : "rgba(255,255,255,0.86)";
        ctx.font = `800 21px ${DISPLAY}`;
        const valTxt = d.rankByPlays ? formatNumber(Math.round(v * countP)) : `${(v * countP).toFixed(0)}h`;
        ctx.fillText(valTxt, bx + barW / 2, baseY - bh - 24);
      }
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillStyle = isPeak ? "#C4B5FD" : "rgba(255,255,255,0.78)";
      ctx.font = `800 24px ${SANS}`;
      ctx.fillText(WEEKDAYS[i], bx + barW / 2, baseY + 46);
    });

    const stats = [
      { label: "FINISH RATE", val: d.finishRate, fmt: v => `${v.toFixed(0)}%`, col: "#FFFFFF", dly: 0.25 },
      { label: "AVG / DAY", val: d.avgPlaysPerDay, fmt: v => formatNumber(Math.round(v)), col: "#C4B5FD", dly: 0.38 },
      { label: "STREAK", val: m.longestStreak?.days || 0, fmt: v => `${Math.round(v)}d`, col: "#A78BFA", dly: 0.50 }
    ];
    stats.forEach((st, i) => {
      const sp = this.easeOutExpo((localT - st.dly) / 0.75);
      const pop = this.easeOutBack((localT - st.dly) / 0.5);
      const sx = 210 + i * 330;
      ctx.save(); ctx.translate(sx, 1300); ctx.scale(Math.max(0.7, pop), Math.max(0.7, pop));
      ctx.globalAlpha = this.clamp01(pop * 1.3);
      ctx.textAlign = "center";
      ctx.fillStyle = st.col; ctx.font = `700 68px ${DISPLAY}`;
      ctx.fillText(st.fmt(st.val * sp), 0, 0);
      ctx.fillStyle = "rgba(255,255,255,0.72)"; ctx.font = `800 20px ${SANS}`;
      this.setTracking(ctx, "3px");
      ctx.fillText(st.label, 0, 62);
      this.setTracking(ctx, "0px");
      ctx.restore();
    });
  }

  // SCENE 8: Harmonized Album Climax — Mystery "?" Flip -> Sleeve & Grooved Vinyl + Scallop Seal
  scene8Anthem(ctx, W, H, t, localT, d) {
    const [c1, c2, c3] = this.anthemPalette;
    const g = ctx.createRadialGradient(W / 2, 700, 60, W / 2, H / 2, H * 0.78);
    g.addColorStop(0, c2); g.addColorStop(0.58, c1); g.addColorStop(1, "#09090B");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    const cx = W / 2, cy = 700;
    this.drawScallopSeal(ctx, cx, cy, 330 * this.beatPulse(t, 6.2), 38, 16, t * 0.25, this.hexToRgba(c3, 0.24));

    const flipP = this.clamp01((localT - 0.95) / 0.6);
    const scaleX = Math.abs(Math.cos(flipP * Math.PI));
    const showArt = flipP >= 0.5;
    const vinylSlide = showArt ? this.easeOutBack((localT - 1.25) / 0.62) : 0;
    const img = this.getArt(d.topSong);

    if (vinylSlide > 0.01) {
      ctx.save(); ctx.translate(cx + 155 * vinylSlide, cy); ctx.rotate(t * 1.45);
      ctx.beginPath(); ctx.arc(0, 0, 225, 0, Math.PI * 2); ctx.fillStyle = "#09090B"; ctx.fill();
      [198, 172, 146, 120].forEach(gr => {
        ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.11)"; ctx.lineWidth = 2; ctx.stroke();
      });
      this.drawArt(ctx, img, -78, -78, 156, 156, 78, 1, d.topSong.title, "#FFFFFF");
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx - 15 * vinylSlide, cy);
    ctx.rotate(showArt ? 0 : Math.sin(t * 3) * 0.035);
    ctx.scale(Math.max(0.02, scaleX), 1);
    if (!showArt) {
      ctx.fillStyle = "rgba(9,9,11,0.88)";
      ctx.beginPath(); ctx.roundRect(-250, -250, 500, 500, 42); ctx.fill();
      ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = "#FFFFFF"; ctx.font = `800 210px ${DISPLAY}`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("?", 0, 10);
    } else {
      this.drawArt(ctx, img, -250, -250, 500, 500, 32, 1, d.topSong.title, "#FFFFFF");
    }
    ctx.restore();

    if (!showArt) {
      this.drawPosterHeader(ctx, "YOUR #1 ANTHEM", "One song ruled your year…", "Wait for it…", localT, "#FFFFFF", "rgba(255,255,255,0.75)", 1110);
    } else {
      const anthemStat = d.rankByPlays ? `${d.topSong.artist} · ${formatNumber(d.topSong.plays)} plays` : `${d.topSong.artist} · ${((d.topSong.ms || 0) / 3600000).toFixed(1)} hrs`;
      this.drawPosterHeader(ctx, "YOUR #1 ANTHEM", d.topSong.title, anthemStat, localT - 1.25, "#FFFFFF", "#FFE4E6", 1110);
    }
  }

  // SCENE 9: Signature Rose-Crimson Solid Poster — Top 5 Songs (Open Editorial Rows)
  scene9Top5Songs(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#E11D48"; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(-0.14);
    ctx.font = `800 140px ${DISPLAY}`; ctx.fillStyle = "rgba(9,9,11,0.09)";
    for (let r = -3; r <= 3; r++) {
      const dir = r % 2 === 0 ? 1 : -1;
      ctx.fillText(`TOP 5 · ${d.yearLabel} · `.repeat(5), -1400 + dir * ((t * 78) % 600), r * 220);
    }
    ctx.restore();
    this.drawPosterHeader(ctx, "ON HEAVY ROTATION", "Top 5 Songs", "These five never left your queue", localT, "#FFFFFF", "#FFE4E6", 220);
    const maxVal = Math.max(1, d.rankByPlays ? (d.top5Songs[0]?.plays || 1) : (d.top5Songs[0]?.ms || 1));
    d.top5Songs.forEach((s, i) => {
      const sVal = d.rankByPlays ? (s.plays || 1) : (s.ms || 1);
      const hrs = ((s.ms || 0) / 3600000).toFixed(1);
      const lbl = d.rankByPlays ? `${formatNumber(s.plays)} plays` : `${hrs}h · ${formatNumber(s.plays)}p`;
      this.drawBoldRow(ctx, 470 + i * 185, i + 1, this.getArt(s), s.title, s.artist, lbl, sVal / maxVal, "#FFFFFF", "#FFFFFF", (localT - 0.10 - i * 0.11) / 0.48, "#FFE4E6");
    });
  }

  // SCENE 10: Midnight Navy + Electric Ice (Cohesive Single Palette, Sculptural Squircle + EQ Emblem, Open Rows!)
  scene10Top5Artists(ctx, W, H, t, localT, d) {
    // Deep cohesive Midnight Navy solid + soft radial spotlight (ZERO muddy purple-pink!)
    ctx.fillStyle = "#0B1120"; ctx.fillRect(0, 0, W, H);
    const spot = ctx.createRadialGradient(W / 2, 750, 40, W / 2, 750, 760);
    spot.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    spot.addColorStop(0.55, "rgba(30, 58, 138, 0.14)");
    spot.addColorStop(1, "rgba(11, 17, 32, 0)");
    ctx.fillStyle = spot; ctx.fillRect(0, 0, W, H);

    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(56,189,248,0.06)", "rgba(255,255,255,0.03)", "arches");

    const cx = W / 2, cy = 765;

    if (localT < 1.1 && d.top5Artists.length > 1) {
      const idx = localT < 0.55 ? Math.min(2, d.top5Artists.length - 1) : 1;
      const cand = d.top5Artists[idx] || d.top5Artists[0];
      const stepT = localT % 0.55;
      const cp = this.easeOutBack(stepT / 0.34);
      this.drawSculpturalEmblem(ctx, cx, cy, 152, t, stepT + 0.25, "#38BDF8", "#BAE6FD");
      ctx.save(); ctx.translate(cx, cy); ctx.scale(0.78 + 0.22 * cp, 0.78 + 0.22 * cp);
      this.drawArt(ctx, this.portraitCache.get(cand.name), -145, -145, 290, 290, 145, 1, cand.name, "#7DD3FC");
      ctx.textAlign = "center"; ctx.fillStyle = "#7DD3FC"; ctx.font = `800 30px ${DISPLAY}`;
      ctx.fillText(`#${idx + 1} ${this.truncateText(ctx, cand.name, 560)}`, 0, 222);
      ctx.restore();
      this.drawPosterHeader(ctx, "COUNTING DOWN", "Who ruled your year?", "Almost at #1…", localT, "#FFFFFF", "#7DD3FC", 225);
    } else {
      const revealT = Math.max(0, localT - 1.1);
      const topA = d.top5Artists[0] || { name: "Top Artist", plays: 0, sharePercent: 0 };
      const pop = this.easeOutBack(revealT / 0.52);

      // Sculptural rotating squircle + audio spectrum halo (NO bare skinny circle lines!)
      this.drawSculpturalEmblem(ctx, cx, cy, 178, t, revealT, "#38BDF8", "#FFFFFF");

      ctx.save(); ctx.translate(cx, cy); ctx.scale(Math.max(0.05, pop), Math.max(0.05, pop));
      this.drawArt(ctx, this.portraitCache.get(topA.name), -168, -168, 336, 336, 168, 1, topA.name, "#FFFFFF");
      ctx.restore();
      this.drawPosterHeader(ctx, "YOUR #1 ARTIST", topA.name, `${d.rankByPlays ? `${formatNumber(topA.plays)} plays` : `${topA.hours || 0} hrs · ${formatNumber(topA.plays)} plays`} · ${topA.sharePercent || 0}% of your year`, revealT, "#FFFFFF", "#38BDF8", 225);

      // Open editorial rows for #2-#5 (ZERO heavy dark boxes, 100% legible, cohesive Ice-Sky ramp!)
      const maxOther = Math.max(1, d.rankByPlays ? (d.top5Artists[1]?.plays || 1) : (d.top5Artists[1]?.totalMs || 1));
      d.top5Artists.slice(1, 5).forEach((a, i) => {
        const rowT = (revealT - 0.14 - i * 0.08) / 0.45;
        const aVal = d.rankByPlays ? (a.plays || 1) : (a.totalMs || 1);
        const aLbl = d.rankByPlays ? `${formatNumber(a.plays)} plays` : `${a.hours || 0}h · ${formatNumber(a.plays)}p`;
        this.drawBoldRow(
          ctx,
          1135 + i * 138,
          `#${i + 2}`,
          this.portraitCache.get(a.name),
          a.name,
          null,
          aLbl,
          aVal / maxOther,
          "#38BDF8",
          "#FFFFFF",
          rowT,
          "#7DD3FC"
        );
      });
    }
  }

  // SCENE 11: Deep Midnight Indigo — Rotating Octagon Halo + Smooth Harmonic Ribbons
  scene11AfterHours(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#06091A"; ctx.fillRect(0, 0, W, H);
    this.drawWaveRibbons(ctx, W, H, t * 0.55, ["rgba(129,140,248,0.16)", "rgba(99,102,241,0.12)"], 120, 0.9, -0.18);

    ctx.save();
    for (let i = 0; i < 42; i++) {
      const rx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const ry = ((Math.sin(i * 78.233 + 1.7) * 24634.6345) % 1 + 1) % 1;
      const sx = 40 + rx * (W - 80);
      const sy = 140 + ry * (H - 360);
      ctx.globalAlpha = 0.25 + 0.55 * Math.abs(Math.sin(t * 1.9 + i * 0.9));
      ctx.fillStyle = i % 3 === 0 ? "#A5B4FC" : "#FFFFFF";
      ctx.beginPath(); ctx.arc(sx, sy, 1.5 + (i % 3) * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();

    const tr = d.afterHoursTrack || d.topSong;
    this.drawPosterHeader(ctx, "11 PM – 4 AM CONFESSION", "After-Hours Anthem", d.afterHoursIsReal ? "Your late-night replay companion" : "When the world went quiet", localT, "#FFFFFF", "#A5B4FC", 240);

    const cx = W / 2, cy = 790;
    this.drawSculpturalEmblem(ctx, cx, cy, 240, t, localT, "#818CF8", "#E0E7FF");

    const pop = this.easeOutBack(localT / 0.58);
    ctx.save(); ctx.translate(cx, cy); ctx.scale(Math.max(0.05, pop), Math.max(0.05, pop));
    this.drawArt(ctx, this.getArt(tr), -220, -220, 440, 440, 38, 1, tr.title, "#A5B4FC");
    ctx.restore();

    const sSz = this.fitText(ctx, tr.title, 860, 56, 30, DISPLAY, 700);
    this.drawMaskedText(ctx, tr.title, cx, 1135, `800 ${sSz}px ${DISPLAY}`, "#FFFFFF", localT, 0.18, 0.45);
    this.drawMaskedText(ctx, `${tr.artist || ""}${tr.plays ? ` · ${formatNumber(tr.plays)} plays` : ""}`, cx, 1200, `700 28px ${SANS}`, "#A5B4FC", localT, 0.28, 0.45);

    [
      { col: "#818CF8", freq: 0.014, spd: 3.4, amp: 44, lw: 6 },
      { col: "#C7D2FE", freq: 0.018, spd: -2.6, amp: 30, lw: 3.5 }
    ].forEach(w => {
      ctx.beginPath();
      for (let x = 110; x <= W - 110; x += 12) {
        const env = Math.sin(((x - 110) / (W - 220)) * Math.PI);
        const y = 1380 + Math.sin(x * w.freq + t * w.spd) * w.amp * env;
        if (x === 110) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = w.col; ctx.lineWidth = w.lw; ctx.lineCap = "round"; ctx.stroke();
    });
  }

  // SCENE 12: Rich Forest Emerald + Crisp Mint (Unified Single Color Family!)
  scene12Discoveries(ctx, W, H, t, localT, d) {
    ctx.fillStyle = "#064E3B"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(52,211,153,0.08)", "rgba(255,255,255,0.04)", "pills");

    const p = this.easeOutExpo(localT / 0.95);
    const discCount = d.newDiscoveriesCount || d.uniqueSongs || 0;
    this.drawPosterHeader(ctx, "EXPLORER VS LOYALIST", `${formatNumber(Math.round(discCount * p))} New Discoveries`, `${d.newPlayPct}% of plays were new finds · ${d.returningPlayPct}% returning`, localT, "#FFFFFF", "#A7F3D0", 230);

    const bx = 88, by = 485, bw = W - 176, bh = 30;
    const nw = Math.max(24, (bw * (d.newPlayPct / 100)) * p);
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 15); ctx.fill();
    ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 15); ctx.clip();
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(bx, by, nw, bh);
    ctx.fillStyle = "#34D399"; ctx.fillRect(bx + nw + 4, by, Math.max(0, bw - nw - 4) * p, bh);
    ctx.restore();

    ctx.textAlign = "left"; ctx.fillStyle = "#FFFFFF"; ctx.font = `800 24px ${SANS}`;
    ctx.fillText(`NEW FINDS · ${d.newPlayPct}%`, bx, 550);
    ctx.textAlign = "right"; ctx.fillStyle = "#6EE7B7";
    ctx.fillText(`CLASSICS · ${d.returningPlayPct}%`, W - bx, 550);

    const counters = [
      { label: "SONGS", val: d.uniqueSongs, col: "#FFFFFF", dly: 0.12 },
      { label: "ARTISTS", val: d.uniqueArtists, col: "#A7F3D0", dly: 0.24 },
      { label: "ALBUMS", val: d.uniqueAlbums, col: "#6EE7B7", dly: 0.36 }
    ];
    counters.forEach((c, i) => {
      const cp = this.easeOutBack((localT - c.dly) / 0.5);
      const cx = 210 + i * 330;
      ctx.save(); ctx.translate(cx, 675); ctx.scale(Math.max(0.75, cp), Math.max(0.75, cp));
      ctx.globalAlpha = this.clamp01(cp * 1.3);
      ctx.textAlign = "center";
      ctx.fillStyle = c.col; ctx.font = `800 62px ${DISPLAY}`;
      ctx.fillText(formatNumber(Math.round((c.val || 0) * p)), 0, 0);
      ctx.fillStyle = "rgba(255,255,255,0.72)"; ctx.font = `700 19px ${SANS}`;
      this.setTracking(ctx, "3px"); ctx.fillText(c.label, 0, 55); this.setTracking(ctx, "0px");
      ctx.restore();
    });

    const list = d.topDiscoveries?.length ? d.topDiscoveries : d.top5Songs.slice(0, 3);
    const maxP = Math.max(1, list[0]?.discPlays || list[0]?.plays || 1);
    list.forEach((tr, i) => {
      const cnt = tr.discPlays || tr.plays || 0;
      this.drawBoldRow(ctx, 845 + i * 195, i + 1, this.getArt(tr), tr.title, tr.artist || "", `${formatNumber(cnt)} plays`, cnt / maxP, "#6EE7B7", "#FFFFFF", (localT - 0.18 - i * 0.11) / 0.48, "#A7F3D0");
    });
  }

  // SCENE 13: Signature Obsidian & Apple Crimson Year-in-Review Verdict Card
  scene13Verdict(ctx, W, H, t, localT, d, m) {
    ctx.fillStyle = "#09090B"; ctx.fillRect(0, 0, W, H);
    this.drawArchitecturalShapes(ctx, W, H, t, "rgba(250,36,60,0.12)", "rgba(255,255,255,0.04)", "arches");
    this.drawWaveRibbons(ctx, W, H, t * 0.65, ["rgba(250,36,60,0.22)", "rgba(251,113,133,0.12)"], 64, 0.85, -0.2);

    const cardPop = this.easeOutBack(localT / 0.58);
    const px = 68, py = 235, pw = W - 136, ph = 1340;
    ctx.save();
    ctx.translate(W / 2, py + ph / 2);
    ctx.scale(0.9 + 0.1 * cardPop, 0.9 + 0.1 * cardPop);
    ctx.translate(-W / 2, -(py + ph / 2));

    ctx.fillStyle = "rgba(16, 16, 22, 0.96)";
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 40); ctx.fill();
    ctx.strokeStyle = "rgba(250, 36, 60, 0.35)"; ctx.lineWidth = 2; ctx.stroke();

    ctx.save(); ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 40); ctx.clip();
    const sx = ((localT * 320) % 1600) - 300;
    const foil = ctx.createLinearGradient(px + sx, py, px + 280 + sx, py + ph);
    foil.addColorStop(0, "rgba(255,255,255,0)"); foil.addColorStop(0.5, "rgba(255,255,255,0.07)"); foil.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = foil; ctx.fillRect(px, py, pw, ph);
    ctx.restore();

    ctx.textAlign = "center"; ctx.fillStyle = "#FB7185"; ctx.font = `800 20px ${SANS}`;
    this.setTracking(ctx, "4px");
    ctx.fillText(`MUSTATS REPLAY ${d.yearLabel}`, W / 2, py + 58);
    this.setTracking(ctx, "0px");

    const topA = d.top5Artists[0] || { name: "Top Artist" };
    this.drawArt(ctx, this.getArt(d.topSong), W / 2 - 145, py + 95, 196, 196, 26, 1, d.topSong.title, "rgba(255,255,255,0.28)");
    this.drawArt(ctx, this.portraitCache.get(topA.name), W / 2 - 15, py + 115, 168, 168, 84, 1, topA.name, "#FA243C");

    const archTitle = this.script?.archetypeTitle || "The Midnight Archivist";
    this.fitText(ctx, archTitle, pw - 90, 58, 34, DISPLAY, 700);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText(archTitle, W / 2, py + 350);
    ctx.fillStyle = "#FB7185"; ctx.font = `800 30px ${DISPLAY}`;
    ctx.fillText(`${formatNumber(m.totalPlays)} plays · ${formatNumber(m.totalHours)} hrs · ${m.activeDaysPct}% active`, W / 2, py + 412);

    ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fillRect(px + 48, py + 460, pw - 96, 1.5);

    ctx.textAlign = "left"; ctx.fillStyle = "#FB7185"; ctx.font = `800 20px ${SANS}`;
    ctx.fillText("TOP ARTISTS", px + 48, py + 510); ctx.fillText("TOP SONGS", 555, py + 510);
    ctx.font = `700 25px ${SANS}`;
    d.top5Artists.slice(0, 5).forEach((a, i) => {
      const rp = this.easeOutExpo((localT - 0.16 - i * 0.06) / 0.42);
      ctx.save(); ctx.globalAlpha = this.clamp01(rp); ctx.fillStyle = "#FFFFFF";
      ctx.fillText(this.truncateText(ctx, `${i + 1}. ${a?.name || ""}`, 405), px + 48 + (1 - rp) * 24, py + 564 + i * 56);
      ctx.restore();
    });
    d.top5Songs.slice(0, 5).forEach((s, i) => {
      const rp = this.easeOutExpo((localT - 0.16 - i * 0.06) / 0.42);
      ctx.save(); ctx.globalAlpha = this.clamp01(rp); ctx.fillStyle = "#FFFFFF";
      ctx.fillText(this.truncateText(ctx, `${i + 1}. ${s?.title || ""}`, 405), 555 + (1 - rp) * 24, py + 564 + i * 56);
      ctx.restore();
    });

    const boxY = py + 875, boxW = (pw - 126) / 2, boxH = 128;
    const recaps = [
      { lbl: "NEW DISCOVERIES", val: formatNumber(d.newDiscoveriesCount || d.uniqueSongs), sub: `${d.newPlayPct}% new finds`, col: "#FFFFFF" },
      { lbl: "UNIQUE CREATORS", val: formatNumber(d.uniqueArtists), sub: `${formatNumber(d.uniqueAlbums)} albums`, col: "#FDA4AF" },
      { lbl: "FINISH RATE", val: `${d.finishRate}%`, sub: `Peak ${formatNaturalHour(m.peakHour)}`, col: "#FFFFFF" },
      { lbl: "BEST STREAK", val: `${m.longestStreak?.days || 0}d`, sub: `${d.peakWeekdayName}s peak`, col: "#FA243C" }
    ];
    recaps.forEach((rc, i) => {
      const rp = this.easeOutBack((localT - 0.35 - i * 0.08) / 0.45);
      const col = i % 2, row = Math.floor(i / 2);
      const rx = px + 48 + col * (boxW + 30);
      const ry = boxY + row * (boxH + 18);
      ctx.save();
      ctx.globalAlpha = this.clamp01(rp);
      ctx.fillStyle = "rgba(255,255,255,0.04)";
      ctx.beginPath(); ctx.roundRect(rx, ry, boxW, boxH, 20); ctx.fill();
      ctx.textAlign = "left";
      ctx.fillStyle = "rgba(255,255,255,0.52)"; ctx.font = `700 17px ${SANS}`;
      ctx.fillText(rc.lbl, rx + 22, ry + 32);
      ctx.fillStyle = rc.col; ctx.font = `800 40px ${DISPLAY}`;
      ctx.fillText(rc.val, rx + 22, ry + 76);
      ctx.fillStyle = "rgba(255,255,255,0.68)"; ctx.font = `600 18px ${SANS}`;
      ctx.fillText(rc.sub, rx + 22, ry + 110);
      ctx.restore();
    });

    ctx.textAlign = "center"; ctx.fillStyle = "#FDA4AF"; ctx.font = `700 22px ${SANS}`;
    ctx.fillText(`${d.top5Genres[0]?.name || "Music"} · ${d.topCountries[0]?.country || "Global"}`, W / 2, py + 1205);
    if (this.script?.archetypeTagline) {
      this.fitText(ctx, this.script.archetypeTagline, pw - 110, 30, 20, SERIF_ITALIC, 400);
      ctx.fillStyle = "rgba(255,255,255,0.78)";
      ctx.fillText(this.script.archetypeTagline, W / 2, py + 1272);
    }
    ctx.restore();
  }

  exportPng() {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas) return;
    const pw = canvas.width, ph = canvas.height;
    canvas.width = 1080; canvas.height = 1920;
    this.renderFrame(TOTAL_DURATION, true);
    try {
      const a = document.createElement("a");
      a.download = `mustats-replay-${this.data.yearLabel}.png`;
      a.href = canvas.toDataURL("image/png");
      a.click();
    } catch (_) {}
    canvas.width = pw; canvas.height = ph;
  }

  exportVideo() {
    const canvas = document.getElementById("rv-canvas");
    const label = document.getElementById("rv-export-label");
    if (!canvas || typeof MediaRecorder === "undefined" || !canvas.captureStream) { this.exportPng(); return; }
    try {
      const stream = canvas.captureStream(60);
      const mime = ["video/mp4", "video/webm;codecs=vp9", "video/webm"].find(m => MediaRecorder.isTypeSupported?.(m)) || "video/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      this._activeRecorder = rec;
      const chunks = [];
      rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = () => {
        this._activeRecorder = null;
        if (!chunks.length) return;
        const blob = new Blob(chunks, { type: mime });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `mustats-replay-${this.data.yearLabel}.${mime.includes("mp4") ? "mp4" : "webm"}`;
        a.click();
        if (label) label.textContent = "Download Video";
      };
      this.currentTime = 0; this.isPlaying = true;
      rec.start();
      if (label) label.textContent = "Recording (10s)…";
      setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 10000);
    } catch (_) { this.exportPng(); }
  }

  sharePng() {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas) return;
    const pw = canvas.width, ph = canvas.height;
    canvas.width = 1080; canvas.height = 1920;
    this.renderFrame(TOTAL_DURATION, true);
    try {
      canvas.toBlob(async blob => {
        canvas.width = pw; canvas.height = ph;
        if (!blob) return;
        const file = new File([blob], `mustats-replay-${this.data.yearLabel}.png`, { type: "image/png" });
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          try { await navigator.share({ title: `My ${this.data.yearLabel} MuStats Replay`, files: [file] }); return; } catch (_) {}
        }
        this.exportPng();
      }, "image/png");
    } catch (_) {
      canvas.width = pw; canvas.height = ph;
      this.exportPng();
    }
  }

  close() {
    this.isOpen = false;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this._holdTimer);
    if (this._activeRecorder?.state === "recording") { try { this._activeRecorder.stop(); } catch (_) {} }
    document.body.style.overflow = "";
    if (this._keyHandler) { window.removeEventListener("keydown", this._keyHandler); this._keyHandler = null; }
    document.getElementById("wrapped-modal")?.remove();
    try { pulsePlayer.pause(); } catch (_) {}
  }
}

export const replayVideo = new ReplayVideoEngine();
