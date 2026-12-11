/**
 * MuStats - Borderless Motion-Graphics Replay '26 Engine
 * - Zero rectangular boxes/blocks: pure masked slide-up kinetic typography,
 *   scale-locking heroes, inline typographic highlights, and hairline editorial rows
 * - One continuous uninterrupted soundtrack from Slide 1 with seamless 1.5s crossfade loop
 * - 60fps pre-baked orb sprites, 3 tileable grain tiles, zero per-frame blur/shadowBlur
 * - Filled Country Silhouettes + Concentric Ripple Rings on Scene 5
 */

import { PulseAnalytics } from "./analytics.js";
import { artEngine } from "./art-engine.js";
import { pulsePlayer } from "./player.js";
import { icon } from "./icons.js";
import { formatNumber, formatMonthFull, formatHour12, pluralize } from "./formatters.js";

const SYS_FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif`;

const SCENES = [
  { id: 0, name: "Hook", start: 0, end: 6, transition: "dissolve" },
  { id: 1, name: "Scale", start: 6, end: 12, transition: "zoom" },
  { id: 2, name: "Eras", start: 12, end: 19, transition: "whip" },
  { id: 3, name: "Genres", start: 19, end: 26, transition: "iris" },
  { id: 4, name: "Passport", start: 26, end: 33, transition: "curtain" },
  { id: 5, name: "Anthem", start: 33, end: 41, transition: "iris" },
  { id: 6, name: "Top 5", start: 41, end: 48, transition: "whip" },
  { id: 7, name: "Artists", start: 48, end: 55, transition: "zoom" },
  { id: 8, name: "Habits", start: 55, end: 62, transition: "curtain" },
  { id: 9, name: "Finale", start: 62, end: 70, transition: "dissolve" }
];

const TOTAL_DURATION = 70;
const PENTONE_HOOK = ["#0D0A29", "#6B2ED9", "#FF4099", "#FF8C26", "#FFF5DB"];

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
    this.artCache = new Map();
    this.portraitCache = new Map();
    this.anthemPalette = ["#4C1D95", "#F43F5E", "#F59E0B"];
    this._worldAtlasGeo = null;

    this._grainPatterns = [];
    this._orbSprites = new Map();
    this._moteSprite = null;

    this._soundtrackIdx = 0;
    this._loopFading = false;

    this._keyHandler = null;
    this._holdTimer = null;
    this._wasHold = false;
    this._renderScale = 1;
  }

  async open(masterState, filteredState, yearLabel = "2026") {
    this.data = this.prepareData(masterState, filteredState, yearLabel);
    this.isOpen = true;
    this.isPlaying = true;
    this.currentTime = 0;
    this.frameCount = 0;
    this._soundtrackIdx = 0;
    this._loopFading = false;

    const isNarrow = window.innerWidth < 768;
    this._renderScale = isNarrow ? 0.6667 : 1;

    try {
      if (pulsePlayer.audio) pulsePlayer.audio.muted = this.isMuted;
    } catch (_) {}

    document.body.style.overflow = "hidden";
    this.renderPlayerShell();
    this.bindControls();
    this.initSprites();

    // Start one continuous soundtrack from Slide 1
    this.startContinuousSoundtrack(0);

    try {
      await Promise.race([
        Promise.all([this.preloadAssets(), document.fonts ? document.fonts.ready : Promise.resolve()]),
        new Promise(res => setTimeout(res, 750))
      ]);
    } catch (_) {}

    this.extractAnthemColors();
    document.getElementById("rv-preloader")?.classList.add("hidden");
    this.lastFrameTs = performance.now();
    this.loop(this.lastFrameTs);
  }

  prepareData(masterState, filteredState, yearLabel) {
    const cleanYear = /^\d{4}$/.test(String(yearLabel)) ? String(yearLabel) : "2026";
    const kpis = PulseAnalytics.computeHeroKPIs(filteredState);
    const hourly = PulseAnalytics.computeHourlyCircadian(filteredState);
    const artists = PulseAnalytics.computeArtistLeaderboard(filteredState, "primary");
    const songs = PulseAnalytics.computeSongsAndAlbums(filteredState);
    const cultural = PulseAnalytics.computeCulturalWorldsAndGraph(filteredState);
    const loyaltyBinge = PulseAnalytics.computeSongLoyaltyVsBinge(filteredState);
    const monthlyYearly = PulseAnalytics.computeMonthlyAndYearly(masterState, filteredState);
    const surprises = PulseAnalytics.computeReplaySurpriseInsights(masterState, filteredState, cleanYear);

    const topArtist = artists.podium[0] || { name: "Top Artist", hours: "0", plays: 0, sharePercent: 0, topTracks: [] };
    const topSong = songs.topSongs[0] || { title: "Top Anthem", artist: topArtist.name, album: "Single", ms: 0, plays: 0 };
    const topRitual = loyaltyBinge.dailyRituals[0] || topSong;
    const topObsession = loyaltyBinge.singleDayObsessions[0] || topSong;
    const genres = (cultural.culturalDistribution || []).slice(0, 5);

    let peakMonth = { month: "", totalHours: "0" };
    if (monthlyYearly.monthsSummary?.length > 0) {
      peakMonth = [...monthlyYearly.monthsSummary].sort((a, b) => parseFloat(b.totalHours) - parseFloat(a.totalHours))[0];
    }

    const totalHoursNum = Math.round(kpis.totalMs / 3600000);
    const topGenreName = genres[0]?.name || "Eclectic Mix";
    const genreSigTrack = songs.topSongs.find(t => PulseAnalytics.classifyCulturalWorld(t, masterState.artMap).name === topGenreName) || topSong;
    const sList = songs.topSongs || [];

    return {
      yearLabel: cleanYear,
      totalHoursNum,
      nonStopDays: (kpis.totalMs / 86400000).toFixed(1),
      kpis,
      hourly,
      topArtist,
      topArtistsList: artists.leaderboard.slice(0, 5),
      topSong,
      topSongsList: sList.slice(0, 16),
      topRitual,
      topObsession,
      peakMonth,
      genres,
      topGenreName,
      genreSigTrack,
      surprises,
      soundtrackOptions: [topSong, sList[1] || topSong, sList[2] || topSong],
      artMap: masterState.artMap || {},
      portraitMap: masterState.portraitMap || {},
      searchHistory: masterState.searchHistory || []
    };
  }

  initSprites() {
    this._grainPatterns = [];
    const probeCanvas = document.getElementById("rv-canvas");
    const probeCtx = probeCanvas?.getContext("2d");
    for (let k = 0; k < 3; k++) {
      const gc = document.createElement("canvas");
      gc.width = 128;
      gc.height = 128;
      const gctx = gc.getContext("2d");
      const img = gctx.createImageData(128, 128);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = (Math.random() * 255) | 0;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 20;
      }
      gctx.putImageData(img, 0, 0);
      if (probeCtx) this._grainPatterns.push(probeCtx.createPattern(gc, "repeat"));
    }

    const orbPalette = ["#F43F5E", "#F59E0B", "#818CF8", "#2DD4BF", "#A78BFA"];
    this._orbSprites.clear();
    orbPalette.forEach(col => {
      const oc = document.createElement("canvas");
      oc.width = 256;
      oc.height = 256;
      const octx = oc.getContext("2d");
      const rg = octx.createRadialGradient(104, 104, 14, 128, 128, 124);
      rg.addColorStop(0, "#FFFFFFCC");
      rg.addColorStop(0.28, col + "DD");
      rg.addColorStop(0.65, col + "55");
      rg.addColorStop(1, col + "00");
      octx.fillStyle = rg;
      octx.beginPath();
      octx.arc(128, 128, 124, 0, Math.PI * 2);
      octx.fill();
      this._orbSprites.set(col, oc);
    });

    const mc = document.createElement("canvas");
    mc.width = 64;
    mc.height = 64;
    const mctx = mc.getContext("2d");
    const mrg = mctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    mrg.addColorStop(0, "rgba(255,255,255,0.85)");
    mrg.addColorStop(0.4, "rgba(255,255,255,0.22)");
    mrg.addColorStop(1, "rgba(255,255,255,0)");
    mctx.fillStyle = mrg;
    mctx.fillRect(0, 0, 64, 64);
    this._moteSprite = mc;
  }

  getOrbSprite(color) {
    return this._orbSprites.get(color) || this._orbSprites.get("#F43F5E");
  }

  // =========================================================================
  // CONTINUOUS SOUNDTRACK & SEAMLESS 30s CROSSFADE LOOP
  // =========================================================================

  async startContinuousSoundtrack(idx = 0) {
    const options = this.data?.soundtrackOptions || [];
    const track = options[idx % Math.max(1, options.length)] || this.data.topSong;
    this._soundtrackIdx = idx % Math.max(1, options.length);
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

    const dur = audio.duration;
    const cur = audio.currentTime;
    const remaining = dur - cur;

    if (remaining <= 1.5 && remaining > 0.08) {
      this._loopFading = true;
      audio.volume = Math.max(0.02, (remaining / 1.5) * 0.85);
    } else if (remaining <= 0.08 || audio.ended) {
      this._loopFading = false;
      audio.currentTime = dur > 10 ? 1.5 : 0;
      audio.volume = 0.05;
      audio.play().catch(() => {});
    } else if (cur < 3.0 && audio.volume < 0.85 && !this._loopFading) {
      audio.volume = Math.min(0.85, audio.volume + 0.03);
    }
  }

  // =========================================================================
  // ASSET PRELOADING & SHELL
  // =========================================================================

  loadSafeImage(url) {
    return new Promise(resolve => {
      if (!url || url.startsWith("data:")) { resolve(null); return; }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      img.onload = () => resolve(img);
      img.onerror = () => {
        const img2 = new Image();
        img2.referrerPolicy = "no-referrer";
        img2.onload = () => resolve(img2);
        img2.onerror = () => resolve(null);
        img2.src = url;
      };
      img.src = url;
    });
  }

  async preloadAssets() {
    const tasks = [];
    const seen = new Set();
    const queueTrack = (t) => {
      if (!t) return;
      const key = t.id || t.key || t.title;
      if (!key || seen.has(key)) return;
      seen.add(key);
      const url = artEngine.getTrackArtworkUrl(t, this.data.artMap, null, { size: "hd" });
      tasks.push(this.loadSafeImage(url).then(img => { if (img) this.artCache.set(key, img); }));
    };

    this.data.topSongsList.slice(0, 16).forEach(queueTrack);
    queueTrack(this.data.surprises?.firstSong);
    queueTrack(this.data.surprises?.afterHours);
    queueTrack(this.data.surprises?.singleDaySpiral);
    (this.data.surprises?.eras || []).forEach(e => queueTrack(e.topSong));

    this.data.topArtistsList.slice(0, 5).forEach(a => {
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
    const img = this.getCachedArt(this.data.topSong);
    if (!img) return;
    try {
      const c = document.createElement("canvas");
      c.width = 24;
      c.height = 24;
      const cx = c.getContext("2d");
      cx.drawImage(img, 0, 0, 24, 24);
      const px = cx.getImageData(0, 0, 24, 24).data;
      const samples = [];
      for (let i = 0; i < px.length; i += 48) {
        const r = px[i], g = px[i + 1], b = px[i + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 36 && lum < 225) samples.push(`rgb(${r},${g},${b})`);
      }
      if (samples.length >= 3) {
        this.anthemPalette = [samples[0], samples[Math.floor(samples.length / 2)], samples[samples.length - 1]];
      }
    } catch (_) {}
  }

  getCachedArt(t) {
    if (!t) return null;
    return this.artCache.get(t.id) || this.artCache.get(t.key) || this.artCache.get(t.title) || this.artCache.get(t.songTitle) || null;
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
          <div class="wrapped-progress-row" id="rv-scrubber-row">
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
            <button class="wrapped-icon-btn" id="rv-cycle-track-btn" title="Switch soundtrack (#1 / #2 / #3)" aria-label="Switch soundtrack" style="width:22px;height:22px;margin-left:2px;background:transparent;border:none;">${icon("shuffle", 12)}</button>
          </div>
          <div class="rv-export-pills hidden" id="rv-export-pills">
            <button class="story-action-btn primary" id="rv-export-video-btn">
              ${icon("export", 14)} <span id="rv-export-label">Download Video</span>
            </button>
            <button class="story-action-btn" id="rv-export-png-btn">
              ${icon("gallery", 14)} <span>Save PNG</span>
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
      this.currentTime = 0;
      this.isPlaying = true;
      this.updatePlayPauseIcon();
      this.startContinuousSoundtrack(this._soundtrackIdx);
    };

    const togglePause = () => {
      this.isPlaying = !this.isPlaying;
      this.updatePlayPauseIcon();
      if (this.isPlaying) {
        this.lastFrameTs = performance.now();
        try { if (pulsePlayer.audio && !this.isMuted) pulsePlayer.audio.play().catch(() => {}); } catch (_) {}
      } else {
        try { if (pulsePlayer.audio) pulsePlayer.audio.pause(); } catch (_) {}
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

    const cycleBtn = document.getElementById("rv-cycle-track-btn");
    if (cycleBtn) {
      cycleBtn.onclick = e => {
        e.stopPropagation();
        this.startContinuousSoundtrack(this._soundtrackIdx + 1);
      };
    }

    document.querySelectorAll("#rv-scrubber-row .wrapped-progress-track").forEach(el => {
      el.style.cursor = "pointer";
      el.onclick = e => {
        e.stopPropagation();
        const idx = parseInt(el.getAttribute("data-scene-idx"), 10);
        if (SCENES[idx]) {
          this.currentTime = SCENES[idx].start;
          this.isPlaying = true;
          this.updatePlayPauseIcon();
        }
      };
    });

    if (canvas) {
      let sx = 0, sy = 0;
      const startHold = () => {
        this._wasHold = false;
        this._holdTimer = setTimeout(() => {
          this._wasHold = true;
          this.isPlaying = false;
          this.updatePlayPauseIcon();
          try { if (pulsePlayer.audio) pulsePlayer.audio.pause(); } catch (_) {}
        }, 180);
      };
      const endHold = () => {
        clearTimeout(this._holdTimer);
        if (this._wasHold) {
          this.isPlaying = true;
          this.lastFrameTs = performance.now();
          this.updatePlayPauseIcon();
          try { if (pulsePlayer.audio && !this.isMuted) pulsePlayer.audio.play().catch(() => {}); } catch (_) {}
        }
      };
      canvas.onmousedown = startHold;
      canvas.onmouseup = endHold;
      canvas.ontouchstart = e => { if (e.touches[0]) { sx = e.touches[0].clientX; sy = e.touches[0].clientY; } startHold(); };
      canvas.ontouchend = e => {
        endHold();
        if (e.changedTouches[0] && !this._wasHold) {
          const dx = e.changedTouches[0].clientX - sx;
          const dy = e.changedTouches[0].clientY - sy;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) this.jumpScene(dx < 0 ? 1 : -1);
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
    const eq = document.getElementById("rv-eq-bars");
    if (eq) eq.classList.toggle("playing", this.isPlaying);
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
        this.currentTime = TOTAL_DURATION;
        this.isPlaying = false;
        this.updatePlayPauseIcon();
      }
    }

    this.frameCount++;
    const sceneIdx = this.getSceneIndex(this.currentTime);
    this.updateHUD(sceneIdx);
    this.updateSeamlessAudioLoop();
    this.renderFrame(this.currentTime);

    this.rafId = requestAnimationFrame(ts => this.loop(ts));
  }

  updateHUD(sceneIdx) {
    SCENES.forEach((s, i) => {
      const bar = document.getElementById(`rv-bar-${i}`);
      if (!bar) return;
      if (i < sceneIdx) bar.style.width = "100%";
      else if (i > sceneIdx) bar.style.width = "0%";
      else bar.style.width = `${Math.min(100, ((this.currentTime - s.start) / (s.end - s.start)) * 100)}%`;
    });

    const isFinale = sceneIdx === SCENES.length - 1;
    document.getElementById("rv-now-playing-pill")?.classList.toggle("hidden", isFinale);
    document.getElementById("rv-export-pills")?.classList.toggle("hidden", !isFinale && this.isPlaying);
  }

  // =========================================================================
  // BORDERLESS MOTION-GRAPHICS TYPOGRAPHY & PRIMITIVES
  // =========================================================================

  clamp01(x) { return Math.max(0, Math.min(1, x)); }
  easeOutExpo(t) { const x = this.clamp01(t); return x === 1 ? 1 : 1 - Math.pow(2, -10 * x); }
  easeOutBack(t) {
    const x = this.clamp01(t);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
  }

  resetPass(ctx) {
    ctx.filter = "none";
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
  }

  hexToRgba(hex, a) {
    const clean = (hex || "#F43F5E").replace("#", "");
    const num = parseInt(clean.length === 3 ? clean.split("").map(x => x + x).join("") : clean, 16);
    const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255;
    return `rgba(${r},${g},${b},${a})`;
  }

  drawPrebakedGrain(ctx, W, H, opacity = 0.055) {
    if (!this._grainPatterns.length) return;
    const pat = this._grainPatterns[Math.floor(this.frameCount / 3) % this._grainPatterns.length];
    if (!pat) return;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  drawAmbientMotes(ctx, W, H, t) {
    if (!this._moteSprite) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) {
      const mx = ((i * 173 + t * (14 + (i % 4) * 5)) % (W + 120)) - 60;
      const my = H - ((t * (28 + (i % 3) * 10) + i * 160) % (H + 120));
      const sz = 28 + (i % 4) * 14;
      ctx.globalAlpha = 0.14 + 0.10 * Math.sin(t * 2 + i);
      ctx.drawImage(this._moteSprite, mx - sz / 2, my - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  drawArtOrFallback(ctx, img, x, y, w, h, r = 24, alpha = 1, label = "M") {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.clip();
    if (img) {
      try { ctx.drawImage(img, x, y, w, h); } catch (_) { this.drawGradientFallback(ctx, x, y, w, h, label); }
    } else {
      this.drawGradientFallback(ctx, x, y, w, h, label);
    }
    ctx.restore();
  }

  drawGradientFallback(ctx, x, y, w, h, label = "M") {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, "#F43F5E");
    g.addColorStop(1, "#6366F1");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    ctx.font = `800 ${Math.round(w * 0.34)}px ${SYS_FONT}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((label || "M").slice(0, 2).toUpperCase(), x + w / 2, y + h / 2);
  }

  drawKicker(ctx, text, x, y, color = "rgba(255,255,255,0.68)", slideP = 1) {
    const p = this.easeOutExpo(slideP);
    ctx.save();
    this.resetPass(ctx);
    ctx.globalAlpha = p;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.font = `700 20px ${SYS_FONT}`;
    const tracked = String(text || "").toUpperCase().split("").join(" ");
    ctx.fillText(tracked, x, y + (1 - p) * 24);
    ctx.restore();
  }

  // Masked Baseline Slide-Up + Dynamic Scale Expansion (1.14 -> 1.0)
  drawKineticHero(ctx, text, x, y, maxW, startSize, minSize, weight = 900, color = "#FFFFFF", slideP = 1) {
    const safe = String(text || "");
    const p = this.easeOutExpo(slideP);
    let size = startSize;
    ctx.save();
    this.resetPass(ctx);
    ctx.font = `${weight} ${size}px ${SYS_FONT}`;
    while (size > minSize && ctx.measureText(safe).width > maxW * 1.9) {
      size -= 2;
      ctx.font = `${weight} ${size}px ${SYS_FONT}`;
    }

    const words = safe.split(" ");
    const lines = [];
    let line = "";
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = word;
        if (lines.length === 2) break;
      } else {
        line = test;
      }
    }
    if (line && lines.length < 2) lines.push(line);
    if (lines.length === 0) lines.push(safe.slice(0, 24));

    const lh = size * 1.14;
    const startY = y - ((lines.length - 1) * lh) / 2;

    lines.forEach((l, i) => {
      const lineP = this.easeOutExpo(slideP - i * 0.06);
      const ly = startY + i * lh;
      const scale = 1.14 - 0.14 * lineP;
      const ySlide = (1 - lineP) * 44;

      ctx.save();
      // Masked line clip box
      ctx.beginPath();
      ctx.rect(x - maxW * 0.65, ly - lh * 0.65, maxW * 1.3, lh * 1.3);
      ctx.clip();

      ctx.translate(x, ly + ySlide);
      ctx.scale(scale, scale);
      ctx.globalAlpha = lineP;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `${weight} ${size}px ${SYS_FONT}`;

      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.fillText(l, 0, 3);
      ctx.fillStyle = color;
      ctx.fillText(l, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  // Inline Typographic Highlight Accent (No box needed)
  drawHighlightedSentence(ctx, segments, x, y, fontSize = 34, slideP = 1) {
    const p = this.easeOutExpo(slideP);
    ctx.save();
    this.resetPass(ctx);
    ctx.globalAlpha = p;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    let totalW = 0;
    segments.forEach(seg => {
      ctx.font = `${seg.weight || 600} ${fontSize}px ${SYS_FONT}`;
      totalW += ctx.measureText(seg.text).width;
    });

    let curX = x - totalW / 2;
    const yPos = y + (1 - p) * 32;
    segments.forEach(seg => {
      ctx.font = `${seg.weight || 600} ${fontSize}px ${SYS_FONT}`;
      ctx.fillStyle = "rgba(0,0,0,0.45)";
      ctx.fillText(seg.text, curX, yPos + 2);
      ctx.fillStyle = seg.color || "#FFFFFF";
      ctx.fillText(seg.text, curX, yPos);
      curX += ctx.measureText(seg.text).width;
    });
    ctx.restore();
  }

  // Open Editorial Data Row (Hairline divider + luminous underline bar, zero boxes)
  drawHairlineRow(ctx, y, leftMain, leftSub, rightVal, barPct, barColor, p, img = null, rank = null) {
    const W = 1080;
    const padX = 100;
    const rowW = W - padX * 2;
    const animP = this.easeOutExpo(p);
    const xSlide = (1 - animP) * 90;

    ctx.save();
    this.resetPass(ctx);
    ctx.globalAlpha = animP;

    let textX = padX + xSlide;
    if (rank !== null) {
      ctx.fillStyle = rank === 1 ? "#F43F5E" : "rgba(255,255,255,0.45)";
      ctx.font = `900 42px ${SYS_FONT}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(`0${rank}`, textX, y + 48);
      textX += 76;
    }

    if (img) {
      this.drawArtOrFallback(ctx, img, textX, y + 6, 84, 84, 16, animP, leftMain);
      textX += 108;
    }

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 32px ${SYS_FONT}`;
    ctx.fillText(String(leftMain || "").slice(0, 24), textX, y + 32);

    if (leftSub) {
      ctx.fillStyle = "rgba(255,255,255,0.64)";
      ctx.font = `500 24px ${SYS_FONT}`;
      ctx.fillText(String(leftSub).slice(0, 30), textX, y + 68);
    }

    ctx.textAlign = "right";
    ctx.fillStyle = barColor || "#FFFFFF";
    ctx.font = `800 32px ${SYS_FONT}`;
    ctx.fillText(rightVal, W - padX + xSlide, y + 34);

    // Sleek 3px luminous underline bar beneath right value / row
    const barW = 240;
    const barX = W - padX - barW + xSlide;
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(barX, y + 66, barW, 3);
    ctx.fillStyle = barColor || "#F43F5E";
    ctx.fillRect(barX, y + 66, barW * this.clamp01(barPct) * animP, 3);

    // 1px hairline gradient divider
    const div = ctx.createLinearGradient(padX, 0, W - padX, 0);
    div.addColorStop(0, "rgba(255,255,255,0.14)");
    div.addColorStop(1, "rgba(255,255,255,0.02)");
    ctx.fillStyle = div;
    ctx.fillRect(padX, y + 108, rowW, 1.5);
    ctx.restore();
  }

  // =========================================================================
  // 10 DISTINCT 60FPS BACKGROUND STYLES
  // =========================================================================

  bgExpandingPentoneArcs(ctx, W, H, t) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, PENTONE_HOOK[0]);
    bg.addColorStop(0.5, "#170C3D");
    bg.addColorStop(1, PENTONE_HOOK[0]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const maxR = Math.hypot(W, H) * 0.62;
    const pulse = 1 + 0.035 * Math.sin(t * 4.2);

    ctx.save();
    for (let i = 0; i < 7; i++) {
      const prog = ((t * 0.36) + i / 7) % 1;
      const rad = Math.max(10, maxR * prog * pulse);
      const sw = Math.max(10, rad * 0.11);
      const color = PENTONE_HOOK[Math.min(4, Math.floor(prog * 4.99))];

      ctx.beginPath();
      ctx.arc(W / 2, H / 2, rad, 0, Math.PI * 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = sw;
      ctx.globalAlpha = (1 - prog * 0.25) * 0.68;
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    const leftMask = ctx.createRadialGradient(-W * 0.1, H * 0.5, W * 0.08, W * 0.16, H * 0.5, W * 0.58);
    leftMask.addColorStop(0, "rgba(13, 10, 41, 0.96)");
    leftMask.addColorStop(0.55, "rgba(13, 10, 41, 0.72)");
    leftMask.addColorStop(1, "rgba(13, 10, 41, 0)");
    ctx.fillStyle = leftMask;
    ctx.fillRect(0, 0, W, H);

    const rightMask = ctx.createRadialGradient(W * 1.1, H * 0.5, W * 0.08, W * 0.84, H * 0.5, W * 0.58);
    rightMask.addColorStop(0, "rgba(13, 10, 41, 0.96)");
    rightMask.addColorStop(0.55, "rgba(13, 10, 41, 0.72)");
    rightMask.addColorStop(1, "rgba(13, 10, 41, 0)");
    ctx.fillStyle = rightMask;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  bgAlbumTunnel(ctx, W, H, localT) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#06111C");
    g.addColorStop(0.5, "#0E3A5D");
    g.addColorStop(1, "#0B525B");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const songs = this.data.topSongsList;
    const count = Math.min(14, Math.max(8, songs.length));
    for (let i = 0; i < count; i++) {
      const zProg = ((localT * 0.28) + i / count) % 1;
      const scale = 0.22 + Math.pow(zProg, 1.8) * 2.1;
      const angle = i * 2.39996 + localT * 0.25;
      const spread = 240 * scale;
      const cx = W / 2 + Math.cos(angle) * spread * 1.25;
      const cy = H / 2 + Math.sin(angle) * spread * 1.65;
      const sz = 165 * scale;
      const alpha = Math.sin(zProg * Math.PI) * 0.55;
      const track = songs[i % songs.length];
      this.drawArtOrFallback(ctx, this.getCachedArt(track), cx - sz / 2, cy - sz / 2, sz, sz, 20 * scale, alpha, track?.title);
    }

    const vig = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, W * 0.75);
    vig.addColorStop(0, "rgba(6, 17, 28, 0.75)");
    vig.addColorStop(1, "rgba(6, 17, 28, 0.35)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
  }

  bgSeasonalRibbon(ctx, W, H, localT) {
    const palettes = [
      ["#2A0817", "#F43F5E"],
      ["#261404", "#F59E0B"],
      ["#160B30", "#818CF8"],
      ["#051B2E", "#2DD4BF"]
    ];
    const idx = Math.floor((localT / 7) * 3.99) % 4;
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, palettes[idx][0]);
    g.addColorStop(1, "#090910");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    for (let r = 0; r < 5; r++) {
      ctx.beginPath();
      const baseY = 380 + r * 260;
      ctx.moveTo(-80, baseY);
      for (let x = 0; x <= W + 80; x += 100) {
        const y = baseY + Math.sin(x * 0.004 + localT * 1.4 + r * 0.9) * 110;
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = palettes[(idx + r) % 4][1];
      ctx.lineWidth = 40 - r * 5;
      ctx.globalAlpha = 0.22;
      ctx.stroke();
    }
    ctx.restore();
  }

  bgLiquidMetaballs(ctx, W, H, localT) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#140724");
    g.addColorStop(0.55, "#3B0764");
    g.addColorStop(1, "#1E1B4B");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const genres = this.data.genres.length ? this.data.genres : [{ name: "Pop", percent: 100, color: "#F43F5E" }];
    const orbColors = ["#F43F5E", "#F59E0B", "#818CF8", "#2DD4BF", "#A78BFA"];

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    genres.forEach((gen, i) => {
      const pct = Math.max(12, gen.percent || 20);
      const rad = 85 + (pct / 100) * 155;
      const cx = W * (0.26 + ((i * 0.22) % 0.52)) + Math.sin(localT * 1.15 + i * 1.7) * 58;
      const cy = 620 + i * 145 + Math.cos(localT * 0.95 + i * 2.1) * 42;
      const sprite = this.getOrbSprite(orbColors[i % orbColors.length]);
      if (sprite) {
        ctx.globalAlpha = 0.9;
        ctx.drawImage(sprite, cx - rad, cy - rad, rad * 2, rad * 2);
      }
    });
    ctx.restore();

    genres.forEach((gen, i) => {
      const pct = Math.max(12, gen.percent || 20);
      const rad = 85 + (pct / 100) * 155;
      const cx = W * (0.26 + ((i * 0.22) % 0.52)) + Math.sin(localT * 1.15 + i * 1.7) * 58;
      const cy = 620 + i * 145 + Math.cos(localT * 0.95 + i * 2.1) * 42;
      ctx.save();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `800 ${Math.max(24, Math.round(rad * 0.22))}px ${SYS_FONT}`;
      ctx.fillText(`${gen.percent}%`, cx, cy - 12);
      ctx.font = `600 20px ${SYS_FONT}`;
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.fillText(gen.name.slice(0, 14), cx, cy + 20);
      ctx.restore();
    });
  }

  // Scene 5: Filled Country Silhouettes + Concentric Translucent Ripple Waves (Zero dots/arcs)
  bgRippleWorldMap(ctx, W, H, localT) {
    ctx.fillStyle = "#090B10";
    ctx.fillRect(0, 0, W, H);

    const countries = this.data.surprises?.passport?.topCountries || [];
    const countryMap = new Map();
    countries.forEach(c => countryMap.set(c.country, c));

    const mapX = 40, mapY = 470, mapW = W - 80, mapH = 540;
    const centroidMap = new Map();

    if (this._worldAtlasGeo && typeof d3 !== "undefined") {
      const projection = d3.geoNaturalEarth1().fitExtent([[mapX, mapY], [mapX + mapW, mapY + mapH]], this._worldAtlasGeo);
      const geoPath = d3.geoPath(projection, ctx);

      // Build ISO lookup from COUNTRY_META via countries list or fallback ISO codes
      const isoLookup = {
        "India": "356",
        "United States": "840",
        "Japan": "392",
        "South Korea": "410",
        "United Kingdom": "826",
        "Canada": "124",
        "Germany": "276"
      };
      const isoToCountry = new Map();
      countries.forEach(c => {
        const iso = isoLookup[c.country];
        if (iso) isoToCountry.set(iso, c);
      });

      this._worldAtlasGeo.features.forEach(feat => {
        const match = isoToCountry.get(String(feat.id).padStart(3, "0"));
        ctx.beginPath();
        geoPath(feat);
        if (match) {
          ctx.fillStyle = this.hexToRgba(match.color, 0.72);
          ctx.fill();
          ctx.strokeStyle = match.color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          const cent = geoPath.centroid(feat);
          if (cent && !isNaN(cent[0]) && !isNaN(cent[1])) {
            centroidMap.set(match.country, { x: cent[0], y: cent[1] });
          }
        } else {
          ctx.fillStyle = "#161922";
          ctx.fill();
          ctx.strokeStyle = "#252A37";
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }
      });
    }

    // Concentric translucent ripple rings around each active country centroid
    const maxHours = Math.max(1, ...countries.map(c => c.hours || 1));
    countries.forEach((c, idx) => {
      const pt = centroidMap.get(c.country) || {
        x: mapX + ((c.lon + 180) / 360) * mapW,
        y: mapY + ((90 - c.lat) / 180) * mapH
      };
      const scale = 0.7 + ((c.hours || 1) / maxHours) * 0.9;
      for (let ring = 0; ring < 4; ring++) {
        const prog = ((localT * 0.35 + ring * 0.25 + idx * 0.14) % 1);
        const rad = (18 + prog * 88) * scale;
        const alpha = (1 - prog) * 0.32;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = this.hexToRgba(c.color || "#F43F5E", alpha);
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    });
  }

  bgAnthemAuraSunburst(ctx, W, H, localT) {
    const [c1, c2, c3] = this.anthemPalette;
    const g = ctx.createRadialGradient(W / 2, 680, 60, W / 2, H / 2, H * 0.72);
    g.addColorStop(0, c2);
    g.addColorStop(0.55, c1);
    g.addColorStop(1, "#07070B");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const cx = W / 2, cy = 670;
    const rays = 44;
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * Math.PI * 2 + localT * 0.18;
      const len = localT < 2
        ? 360 - localT * 85 + Math.sin(localT * 8 + i) * 22
        : 300 + Math.sin(localT * 5.5 + i * 0.7) * 52;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 230, cy + Math.sin(ang) * 230);
      ctx.lineTo(cx + Math.cos(ang) * (230 + len), cy + Math.sin(ang) * (230 + len));
      ctx.strokeStyle = i % 2 === 0 ? c3 : "#FFFFFF";
      ctx.globalAlpha = localT < 2 ? 0.34 : 0.42;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.restore();
  }

  bgKineticMarquee(ctx, W, H, localT) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#1B060B");
    g.addColorStop(0.5, "#4C0519");
    g.addColorStop(1, "#180A04");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-0.18);
    ctx.font = `900 138px ${SYS_FONT}`;
    ctx.textBaseline = "middle";
    const phrase = `ON REPEAT · ${this.data.yearLabel} · TOP 5 · `;
    for (let row = -5; row <= 5; row++) {
      const dir = row % 2 === 0 ? 1 : -1;
      const offset = ((localT * 110 * dir) % 900);
      ctx.fillStyle = row % 2 === 0 ? "rgba(244, 63, 94, 0.10)" : "rgba(245, 158, 11, 0.08)";
      ctx.fillText(phrase.repeat(3), -1400 + offset, row * 210);
    }
    ctx.restore();
  }

  bgSpotlightOrbit(ctx, W, H, localT) {
    const g = ctx.createRadialGradient(W / 2, 580, 40, W / 2, H / 2, H * 0.78);
    g.addColorStop(0, "#4C0519");
    g.addColorStop(0.45, "#1E1B4B");
    g.addColorStop(1, "#07070B");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const cx = W / 2, cy = 620;
    [245, 305, 375].forEach((r, idx) => {
      ctx.beginPath();
      const rot = localT * (idx % 2 === 0 ? 0.5 : -0.35);
      ctx.arc(cx, cy, r, rot, rot + Math.PI * 1.45);
      ctx.strokeStyle = idx === 0 ? "#F43F5E" : idx === 1 ? "#818CF8" : "#2DD4BF";
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
    });
    ctx.restore();
  }

  bgNocturnalRadar(ctx, W, H, localT) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#050511");
    g.addColorStop(0.55, "#111038");
    g.addColorStop(1, "#090914");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    const cx = W / 2, cy = 580;
    [120, 210, 300].forEach(r => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(129, 140, 248, 0.25)";
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    const sweepAng = -Math.PI / 2 + localT * 1.15;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 300, sweepAng - 0.55, sweepAng);
    ctx.closePath();
    ctx.fillStyle = "rgba(45, 212, 191, 0.16)";
    ctx.fill();
    ctx.restore();
  }

  bgHolographicFinale(ctx, W, H, localT) {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#0A0714");
    g.addColorStop(0.5, "#1A0B2E");
    g.addColorStop(1, "#0B1120");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    const spriteA = this.getOrbSprite("#F43F5E");
    const spriteB = this.getOrbSprite("#818CF8");
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 8; i++) {
      const bx = ((i * 210 + localT * 28) % (W + 160)) - 80;
      const by = H - ((localT * 48 + i * 190) % (H + 160));
      const sz = 90 + (i % 3) * 45;
      ctx.globalAlpha = 0.28;
      ctx.drawImage(i % 2 === 0 ? spriteA : spriteB, bx - sz / 2, by - sz / 2, sz, sz);
    }
    ctx.restore();
  }

  // =========================================================================
  // MAIN FRAME RENDERER (BORDERLESS KINETIC FOREGROUND)
  // =========================================================================

  renderFrame(t, forceFullScale = false) {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const W = 1080, H = 1920;

    const sceneIdx = this.getSceneIndex(t);
    const scene = SCENES[sceneIdx];
    const localT = Math.max(0, t - scene.start);
    const sceneDur = Math.max(1, scene.end - scene.start);
    const d = this.data;

    ctx.save();
    if (!forceFullScale && this._renderScale !== 1) {
      ctx.scale(this._renderScale, this._renderScale);
    }
    this.resetPass(ctx);

    const transDur = 0.45;
    if (localT < transDur && sceneIdx > 0) {
      const p = this.easeOutExpo(localT / transDur);
      if (scene.transition === "whip") {
        ctx.translate((1 - p) * W * 0.24, 0);
      } else if (scene.transition === "zoom") {
        const sc = 0.90 + 0.10 * p;
        ctx.translate(W / 2, H / 2);
        ctx.scale(sc, sc);
        ctx.translate(-W / 2, -H / 2);
      } else if (scene.transition === "curtain") {
        ctx.beginPath();
        ctx.rect(0, H * (1 - p), W, H * p);
        ctx.clip();
      } else if (scene.transition === "iris") {
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, Math.hypot(W, H) * 0.65 * p, 0, Math.PI * 2);
        ctx.clip();
      }
    }

    ctx.save();
    const kbScale = 1 + 0.04 * (localT / sceneDur);
    ctx.translate(W / 2, H / 2);
    ctx.scale(kbScale, kbScale);
    ctx.translate(-W / 2, -H / 2);

    const bgHandlers = [
      () => this.bgExpandingPentoneArcs(ctx, W, H, t),
      () => this.bgAlbumTunnel(ctx, W, H, localT),
      () => this.bgSeasonalRibbon(ctx, W, H, localT),
      () => this.bgLiquidMetaballs(ctx, W, H, localT),
      () => this.bgRippleWorldMap(ctx, W, H, localT),
      () => this.bgAnthemAuraSunburst(ctx, W, H, localT),
      () => this.bgKineticMarquee(ctx, W, H, localT),
      () => this.bgSpotlightOrbit(ctx, W, H, localT),
      () => this.bgNocturnalRadar(ctx, W, H, localT),
      () => this.bgHolographicFinale(ctx, W, H, localT)
    ];
    bgHandlers[sceneIdx]();
    ctx.restore();

    this.drawPrebakedGrain(ctx, W, H, 0.055);
    this.drawAmbientMotes(ctx, W, H, t);
    this.resetPass(ctx);

    if (sceneIdx === 0) this.drawScene0Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 1) this.drawScene1Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 2) this.drawScene2Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 3) this.drawScene3Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 4) this.drawScene4Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 5) this.drawScene5Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 6) this.drawScene6Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 7) this.drawScene7Foreground(ctx, W, H, localT, d);
    else if (sceneIdx === 8) this.drawScene8Foreground(ctx, W, H, localT, d);
    else this.drawScene9Foreground(ctx, W, H, localT, d);

    ctx.restore();
  }

  // Scene 0 (0-6s): The Hook
  drawScene0Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "PRESS PLAY ON YOUR MEMORY", W / 2, 650, "rgba(255,245,219,0.72)", localT / 0.7);
    this.drawKineticHero(ctx, `REPLAY ${d.yearLabel}`, W / 2, 790, 920, 122, 88, 900, "#FFFFFF", (localT - 0.15) / 0.85);
    this.drawHighlightedSentence(
      ctx,
      [
        { text: `${formatNumber(d.totalHoursNum)} hours `, color: "#FBBF24", weight: 800 },
        { text: "of late nights, loops & obsessions.", color: "rgba(255,255,255,0.82)", weight: 600 }
      ],
      W / 2, 980, 34, (localT - 0.35) / 0.85
    );
  }

  // Scene 1 (6-12s): First Play & Total Scale (Borderless)
  drawScene1Foreground(ctx, W, H, localT, d) {
    const fs = d.surprises?.firstSong;
    this.drawKicker(ctx, fs ? `IT ALL BEGAN ON ${fs.formattedDate}` : `YOUR ${d.yearLabel} IN NUMBERS`, W / 2, 280, "#2DD4BF", localT / 0.7);

    if (fs) {
      this.drawArtOrFallback(ctx, this.getCachedArt(fs), W / 2 - 56, 335, 112, 112, 22, this.easeOutExpo(localT / 0.8), fs.title);
      this.drawKineticHero(ctx, `${fs.title}`, W / 2, 488, 820, 34, 24, 700, "#FFFFFF", (localT - 0.1) / 0.8);
      this.drawKineticHero(ctx, fs.artist, W / 2, 530, 760, 24, 18, 500, "rgba(255,255,255,0.68)", (localT - 0.15) / 0.8);
    }

    const p = this.easeOutExpo(localT / 1.3);
    const hrs = Math.round(d.totalHoursNum * p);
    const beat = 1 + 0.018 * Math.sin(localT * 4.5);
    ctx.save();
    ctx.translate(W / 2, 870);
    ctx.scale(beat, beat);
    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `900 176px ${SYS_FONT}`;
    ctx.fillText(`${formatNumber(hrs)}`, 0, 0);
    ctx.fillStyle = "#2DD4BF";
    ctx.font = `800 36px ${SYS_FONT}`;
    ctx.fillText("HOURS", 0, 116);
    ctx.restore();

    this.drawHighlightedSentence(
      ctx,
      [
        { text: "That's ", color: "rgba(255,255,255,0.70)", weight: 500 },
        { text: `${d.nonStopDays} straight days`, color: "#FBBF24", weight: 800 },
        { text: ` — ${d.kpis.activeDaysRatio}% of the year.`, color: "rgba(255,255,255,0.70)", weight: 500 }
      ],
      W / 2, 1190, 34, (localT - 0.25) / 0.9
    );
  }

  // Scene 2 (12-19s): 4 Musical Eras (Floating Borderless Polaroids)
  drawScene2Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "FOUR CHAPTERS. ONE SOUNDTRACK.", W / 2, 260, "#F59E0B", localT / 0.7);
    const peakText = d.peakMonth?.month
      ? `${formatMonthFull(d.peakMonth.month)} hit hardest — ${d.peakMonth.totalHours} hours.`
      : "Every chapter had its own anthem.";
    this.drawKineticHero(ctx, peakText, W / 2, 355, 880, 40, 28, 800, "#FFFFFF", localT / 0.85);

    const eras = d.surprises?.eras || [];
    const cardW = 390;
    eras.slice(0, 4).forEach((era, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cx = 290 + col * 500;
      const cy = 720 + row * 480;
      const pop = this.easeOutBack((localT - i * 0.20) / 0.7);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((i % 2 === 0 ? -0.035 : 0.035) * pop);
      ctx.scale(0.84 + 0.16 * pop, 0.84 + 0.16 * pop);
      ctx.globalAlpha = pop;

      this.drawArtOrFallback(ctx, this.getCachedArt(era.topSong), -cardW / 2, -160, cardW, 250, 26, 1, era.topArtist);
      ctx.textAlign = "center";
      ctx.fillStyle = era.colors[0];
      ctx.font = `800 22px ${SYS_FONT}`;
      ctx.fillText(`${era.monthsLabel.toUpperCase()} · ${era.hours}H`, 0, 125);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 28px ${SYS_FONT}`;
      ctx.fillText((era.topSong?.title || era.topArtist).slice(0, 22), 0, 165);
      ctx.fillStyle = "rgba(255,255,255,0.68)";
      ctx.font = `500 22px ${SYS_FONT}`;
      ctx.fillText(era.topArtist.slice(0, 24), 0, 200);
      ctx.restore();
    });
  }

  // Scene 3 (19-26s): Genre Universe (Borderless Hairline Rows)
  drawScene3Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "YOUR SONIC GRAVITY", W / 2, 255, "#F43F5E", localT / 0.7);
    this.drawKineticHero(ctx, d.topGenreName, W / 2, 350, 900, 76, 48, 900, "#FFFFFF", (localT - 0.15) / 0.8);
    this.drawHighlightedSentence(
      ctx,
      [
        { text: `${d.genres[0]?.percent || 100}% of your year `, color: "#F59E0B", weight: 800 },
        { text: `anchored by ${d.genreSigTrack.title.slice(0, 22)}`, color: "rgba(255,255,255,0.75)", weight: 600 }
      ],
      W / 2, 455, 30, (localT - 0.3) / 0.8
    );

    const orbColors = ["#F43F5E", "#F59E0B", "#818CF8", "#2DD4BF"];
    d.genres.slice(0, 4).forEach((g, i) => {
      this.drawHairlineRow(
        ctx,
        1300 + i * 114,
        g.name,
        null,
        `${g.percent}%`,
        (g.percent || 0) / 100,
        orbColors[i % orbColors.length],
        localT - i * 0.14
      );
    });
  }

  // Scene 4 (26-33s): Global Sound Passport (Borderless Hairline Rows)
  drawScene4Foreground(ctx, W, H, localT, d) {
    const pass = d.surprises?.passport || { countriesExplored: 1, topCountries: [] };
    const tc = pass.topCountries;
    this.drawKicker(ctx, "NO BORDERS IN YOUR HEADPHONES", W / 2, 255, "#2DD4BF", localT / 0.7);
    this.drawKineticHero(ctx, `${pluralize(pass.countriesExplored || 1, "COUNTRY", "COUNTRIES").toUpperCase()}`, W / 2, 345, 880, 74, 48, 900, "#FFFFFF", localT / 0.8);

    const routeLine = tc.length >= 3
      ? `From ${tc[1].country} to ${tc[2].country}, with ${tc[0].country} leading the way.`
      : `With ${tc[0]?.country || "your favorites"} leading the way.`;
    this.drawKineticHero(ctx, routeLine, W / 2, 428, 860, 30, 22, 600, "rgba(255,255,255,0.82)", localT / 0.9);

    const maxPct = Math.max(1, tc[0]?.percent || 100);
    tc.slice(0, 4).forEach((c, i) => {
      this.drawHairlineRow(
        ctx,
        1090 + i * 124,
        c.country,
        `Top Artist: ${c.topArtist}`,
        `${c.percent}%`,
        (c.percent || 0) / maxPct,
        c.color || "#2DD4BF",
        localT - i * 0.16
      );
    });
  }

  // Scene 5 (33-41s): #1 Anthem (Borderless)
  drawScene5Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "YOU COULDN'T LET THIS ONE GO", W / 2, 260, "#F59E0B", localT / 0.7);
    if (localT < 2.0) {
      this.drawKineticHero(ctx, "Your #1 Anthem is...", W / 2, H / 2, 840, 68, 48, 800, "#FFF5DB", localT / 0.75);
      return;
    }

    const p = this.easeOutBack((localT - 2.0) / 0.95);
    const beat = 1 + 0.022 * Math.sin(localT * 5.0);
    const img = this.getCachedArt(d.topSong);
    const sleeveSz = 490 * beat;
    const sleeveX = W / 2 - sleeveSz / 2 - 45;
    const sleeveY = 415 - (sleeveSz - 490) / 2;

    ctx.save();
    const vinylX = sleeveX + sleeveSz * (0.5 + 0.42 * Math.min(1, p));
    const vinylY = sleeveY + sleeveSz / 2;
    const vRad = 224 * beat;
    ctx.translate(vinylX, vinylY);
    ctx.rotate(localT * 1.4);

    ctx.beginPath();
    ctx.arc(0, 0, vRad, 0, Math.PI * 2);
    ctx.fillStyle = "#111116";
    ctx.fill();
    [190, 160, 130, 100].forEach(gr => {
      ctx.beginPath();
      ctx.arc(0, 0, gr, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.10)";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    this.drawArtOrFallback(ctx, img, -76, -76, 152, 152, 76, 1, d.topSong.title);
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = "#09090B";
    ctx.fill();
    ctx.restore();

    this.drawArtOrFallback(ctx, img, sleeveX, sleeveY, sleeveSz, sleeveSz, 34, 1, d.topSong.title);

    this.drawKineticHero(ctx, d.topSong.title, W / 2, 1060, 880, 70, 42, 900, "#FFFFFF", p);
    this.drawKineticHero(ctx, d.topSong.artist, W / 2, 1165, 840, 38, 26, 600, "rgba(255,255,255,0.80)", p);

    const hrs = (d.topSong.ms / 3600000).toFixed(1);
    this.drawHighlightedSentence(
      ctx,
      [
        { text: `${formatNumber(d.topSong.plays)} plays · ${hrs} hours. `, color: "#F59E0B", weight: 800 },
        { text: `Officially your ${d.yearLabel} anthem.`, color: "rgba(255,255,255,0.76)", weight: 600 }
      ],
      W / 2, 1320, 32, p
    );
  }

  // Scene 6 (41-48s): Top 5 Songs (Borderless Hairline Editorial Rows)
  drawScene6Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "THE UNSKIPPABLES", W / 2, 235, "#F59E0B", localT / 0.7);
    this.drawKineticHero(ctx, "Your Top 5 tracks — on repeat when nothing else would do.", W / 2, 325, 860, 34, 24, 700, "#FFFFFF", localT / 0.8);

    const maxPlays = Math.max(1, d.topSongsList[0]?.plays || 1);
    d.topSongsList.slice(0, 5).forEach((s, i) => {
      this.drawHairlineRow(
        ctx,
        450 + i * 210,
        s.title,
        s.artist,
        `${formatNumber(s.plays)} plays`,
        (s.plays || 0) / maxPlays,
        i === 0 ? "#F43F5E" : "#F59E0B",
        localT - i * 0.16,
        this.getCachedArt(s),
        i + 1
      );
    });
  }

  // Scene 7 (48-55s): Top Artists
  drawScene7Foreground(ctx, W, H, localT, d) {
    this.drawKicker(ctx, "THE VOICE OF YOUR YEAR", W / 2, 260, "#F43F5E", localT / 0.7);

    const beat = 1 + 0.02 * Math.sin(localT * 4.5);
    const p1 = this.portraitCache.get(d.topArtist.name);
    const rad = 190 * beat;
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, 620, rad, 0, Math.PI * 2);
    ctx.clip();
    if (p1) {
      try { ctx.drawImage(p1, W / 2 - rad, 620 - rad, rad * 2, rad * 2); } catch (_) { this.drawGradientFallback(ctx, W / 2 - rad, 620 - rad, rad * 2, rad * 2, d.topArtist.name); }
    } else {
      this.drawGradientFallback(ctx, W / 2 - rad, 620 - rad, rad * 2, rad * 2, d.topArtist.name);
    }
    ctx.restore();

    this.drawKineticHero(ctx, d.topArtist.name, W / 2, 900, 880, 78, 48, 900, "#FFFFFF", localT / 0.8);
    this.drawHighlightedSentence(
      ctx,
      [
        { text: `${d.topArtist.hours} hours · ${d.topArtist.sharePercent}%`, color: "#F43F5E", weight: 800 },
        { text: ` — led by ${(d.topArtist.topTracks?.[0]?.title || d.topSong.title).slice(0, 20)}`, color: "rgba(255,255,255,0.78)", weight: 600 }
      ],
      W / 2, 995, 30, localT / 0.9
    );

    const others = d.topArtistsList.slice(1, 5);
    others.forEach((a, i) => {
      const cx = 180 + i * 240;
      const cy = 1260 + (i === 1 || i === 2 ? 40 : 0);
      const pImg = this.portraitCache.get(a.name);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 78, 0, Math.PI * 2);
      ctx.clip();
      if (pImg) {
        try { ctx.drawImage(pImg, cx - 78, cy - 78, 156, 156); } catch (_) { this.drawGradientFallback(ctx, cx - 78, cy - 78, 156, 156, a.name); }
      } else {
        this.drawGradientFallback(ctx, cx - 78, cy - 78, 156, 156, a.name);
      }
      ctx.restore();

      ctx.textAlign = "center";
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `700 24px ${SYS_FONT}`;
      ctx.fillText(`#${i + 2} ${a.name.slice(0, 13)}`, cx, cy + 114);
      ctx.fillStyle = "rgba(255,255,255,0.65)";
      ctx.font = `600 21px ${SYS_FONT}`;
      ctx.fillText(`${a.hours}h`, cx, cy + 146);
    });
  }

  // Scene 8 (55-62s): Secret Habits (Borderless Hairline Split)
  drawScene8Foreground(ctx, W, H, localT, d) {
    const pk = formatHour12(d.hourly.peakHour);
    const ah = d.surprises?.afterHours;
    this.drawKicker(ctx, "WHEN THE WORLD WENT QUIET", W / 2, 235, "#2DD4BF", localT / 0.7);
    this.drawKineticHero(
      ctx,
      `${pk} was your peak hour — and ${ah?.title || d.topRitual.title} owned your late nights.`,
      W / 2, 330, 860, 34, 24, 700, "#FFFFFF", localT / 0.85
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `900 84px ${SYS_FONT}`;
    ctx.fillText(pk, W / 2, 560);
    ctx.fillStyle = "#2DD4BF";
    ctx.font = `700 32px ${SYS_FONT}`;
    ctx.fillText(d.hourly.chronotype || "Night Owl", W / 2, 625);

    if (ah) {
      this.drawHairlineRow(
        ctx, 1020,
        ah.title,
        `After-Hours · ${formatNumber(ah.latePlays)} late-night plays`,
        "11 PM–4 AM",
        0.85,
        "#818CF8",
        localT - 0.15,
        this.getCachedArt(ah)
      );
    }

    const sp = d.surprises?.singleDaySpiral;
    if (sp) {
      this.drawHairlineRow(
        ctx, 1240,
        sp.songTitle,
        `Single-Day Spiral · ${sp.formattedDate}`,
        `${sp.plays} plays`,
        1.0,
        "#F43F5E",
        localT - 0.30,
        this.getCachedArt(sp)
      );
    }
  }

  // Scene 9 (62-70s): Borderless Editorial Finale Poster
  drawScene9Foreground(ctx, W, H, localT, d) {
    const pers = d.surprises?.personality || { archetypeTitle: "The Midnight Purist", completionRate: 99.4 };
    this.drawKicker(ctx, `YOUR ${d.yearLabel}, FRAMED.`, W / 2, 250, "#F59E0B", 1);

    this.drawArtOrFallback(ctx, this.getCachedArt(d.topSong), W / 2 - 155, 305, 310, 310, 32, 1, d.topSong.title);

    this.drawKineticHero(ctx, `${formatNumber(d.totalHoursNum)} Hours`, W / 2, 695, 880, 92, 60, 900, "#FFFFFF", 1);
    this.drawHighlightedSentence(
      ctx,
      [
        { text: `${pers.archetypeTitle} · `, color: "#FBBF24", weight: 800 },
        { text: `${pers.completionRate}% Completion`, color: "rgba(255,255,255,0.8)", weight: 600 }
      ],
      W / 2, 775, 30, 1
    );

    // Hairline divider
    const div = ctx.createLinearGradient(110, 0, W - 110, 0);
    div.addColorStop(0, "rgba(255,255,255,0.02)");
    div.addColorStop(0.5, "rgba(255,255,255,0.22)");
    div.addColorStop(1, "rgba(255,255,255,0.02)");
    ctx.fillStyle = div;
    ctx.fillRect(110, 835, W - 220, 1.5);

    ctx.textAlign = "left";
    ctx.fillStyle = "#F43F5E";
    ctx.font = `800 22px ${SYS_FONT}`;
    ctx.fillText("TOP ARTISTS", 126, 890);
    ctx.fillText("TOP SONGS", 560, 890);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = `600 28px ${SYS_FONT}`;
    d.topArtistsList.slice(0, 5).forEach((a, i) => ctx.fillText(`${i + 1}. ${a.name.slice(0, 16)}`, 126, 948 + i * 62));
    d.topSongsList.slice(0, 5).forEach((s, i) => ctx.fillText(`${i + 1}. ${s.title.slice(0, 16)}`, 560, 948 + i * 62));

    const topCountry = d.surprises?.passport?.topCountries?.[0]?.country || "Global";
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    ctx.font = `600 25px ${SYS_FONT}`;
    ctx.fillText(`${d.topGenreName} · ${topCountry} · Peak ${formatHour12(d.hourly.peakHour)}`, W / 2, 1345);
  }

  // =========================================================================
  // FULL-HD EXPORT (VIDEO / PNG / SHARE) & CLEANUP
  // =========================================================================

  renderFullResSnapshot(time) {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas) return null;
    const prevW = canvas.width, prevH = canvas.height;
    canvas.width = 1080;
    canvas.height = 1920;
    this.renderFrame(time, true);
    const dataUrl = canvas.toDataURL("image/png");
    canvas.width = prevW;
    canvas.height = prevH;
    return { canvas, dataUrl };
  }

  exportVideo() {
    const canvas = document.getElementById("rv-canvas");
    const label = document.getElementById("rv-export-label");
    if (!canvas || typeof MediaRecorder === "undefined" || !canvas.captureStream) {
      this.exportPng();
      return;
    }
    try {
      const stream = canvas.captureStream(60);
      const mime = MediaRecorder.isTypeSupported("video/mp4") ? "video/mp4" : "video/webm;codecs=vp9";
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      const chunks = [];
      recorder.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `mustats-replay-${this.data.yearLabel}.${mime.includes("mp4") ? "mp4" : "webm"}`;
        a.click();
        URL.revokeObjectURL(url);
        if (label) label.textContent = "Download Video";
      };
      this.currentTime = 0;
      this.isPlaying = true;
      recorder.start();
      if (label) label.textContent = "Recording (10s)…";
      setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 10000);
    } catch (_) {
      this.exportPng();
    }
  }

  exportPng() {
    try {
      const snap = this.renderFullResSnapshot(TOTAL_DURATION);
      if (!snap) return;
      const a = document.createElement("a");
      a.download = `mustats-replay-${this.data.yearLabel}.png`;
      a.href = snap.dataUrl;
      a.click();
    } catch (_) {}
  }

  sharePng() {
    const canvas = document.getElementById("rv-canvas");
    if (!canvas) return;
    const prevW = canvas.width, prevH = canvas.height;
    canvas.width = 1080;
    canvas.height = 1920;
    this.renderFrame(TOTAL_DURATION, true);
    try {
      canvas.toBlob(async blob => {
        canvas.width = prevW;
        canvas.height = prevH;
        if (!blob) return;
        const file = new File([blob], `mustats-replay-${this.data.yearLabel}.png`, { type: "image/png" });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ title: `My ${this.data.yearLabel} MuStats Replay`, files: [file] }); return; } catch (_) {}
        }
        this.exportPng();
      }, "image/png");
    } catch (_) {
      canvas.width = prevW;
      canvas.height = prevH;
      this.exportPng();
    }
  }

  close() {
    this.isOpen = false;
    cancelAnimationFrame(this.rafId);
    clearTimeout(this._holdTimer);
    document.body.style.overflow = "";
    if (this._keyHandler) {
      window.removeEventListener("keydown", this._keyHandler);
      this._keyHandler = null;
    }
    const modal = document.getElementById("wrapped-modal");
    if (modal) modal.remove();
    try { pulsePlayer.pause(); } catch (_) {}
  }
}

export const replayVideo = new ReplayVideoEngine();
