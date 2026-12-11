/**
 * MuStats - Cinematic "Replay Story" Experience (10-Slide Vertical Engine)
 * Full-screen mobile (100dvh) & centered 9:16 desktop stage, dynamic artwork color extraction,
 * synced 30s audio previews with 400ms fade, kinetic typography, and 1080x1920 / 1080x1080 PNG export.
 */

import { PulseAnalytics } from "./analytics.js";
import { artEngine } from "./art-engine.js";
import { pulsePlayer } from "./player.js";

const STORY_THEMES = {
  obsidian: { name: "Obsidian Glass", bg1: "#09090B", bg2: "#16111B", accent: "#FA243C", accent2: "#FF5E7E" },
  crimson: { name: "Apple Crimson", bg1: "#1D050A", bg2: "#3B0A16", accent: "#FA243C", accent2: "#FF8A9E" },
  aurora: { name: "Midnight Aurora", bg1: "#070B18", bg2: "#121C36", accent: "#38BDF8", accent2: "#818CF8" }
};

export class BitChordWrapped {
  constructor() {
    this.currentSlide = 0;
    this.totalSlides = 10;
    this.slideDuration = 7000;
    this.isOpen = false;
    this.isPaused = false;
    this.isMuted = false;
    this.rafId = null;
    this.elapsedMs = 0;
    this.lastTick = 0;
    this.data = null;
    this.posterTheme = "obsidian";
    this.posterFormat = "story"; // 'story' (1080x1920) | 'square' (1080x1080)
    this.palette = ["#FA243C", "#8B5CF6", "#1E1B4B"];
    this._keyHandler = null;
    this._holdTimer = null;
    this._wasHold = false;
  }

  open(masterState, filteredState, yearLabel = "2026") {
    this.data = this.prepareWrappedData(masterState, filteredState, yearLabel);
    this.isOpen = true;
    this.isPaused = false;
    this.currentSlide = 0;
    this.elapsedMs = 0;

    // Unlock audio cleanly on user gesture
    try {
      if (pulsePlayer && pulsePlayer.audio) {
        pulsePlayer.audio.muted = this.isMuted;
      }
    } catch (_) {}

    document.body.style.overflow = "hidden";
    this.renderModal();
    this.extractArtworkPalette();
    this.showSlide(0);
    this.bindGlobalKeys();
  }

  prepareWrappedData(masterState, filteredState, yearLabel) {
    const kpis = PulseAnalytics.computeHeroKPIs(filteredState);
    const hourly = PulseAnalytics.computeHourlyCircadian(filteredState);
    const artists = PulseAnalytics.computeArtistLeaderboard(filteredState, "primary");
    const songs = PulseAnalytics.computeSongsAndAlbums(filteredState);
    const cultural = PulseAnalytics.computeCulturalWorldsAndGraph(filteredState);
    const loyaltyBinge = PulseAnalytics.computeSongLoyaltyVsBinge(filteredState);
    const monthlyYearly = PulseAnalytics.computeMonthlyAndYearly(masterState, filteredState);

    const topArtist = artists.podium[0] || { name: "Unknown Artist", hours: "0", plays: 0, sharePercent: 0, topTracks: [] };
    const topSong = songs.topSongs[0] || { title: "Unknown Song", artist: "Unknown Artist", ms: 0, plays: 0 };
    const topRitual = loyaltyBinge.dailyRituals[0] || topSong;
    const topObsession = loyaltyBinge.singleDayObsessions[0] || topSong;

    // Peak month
    let peakMonth = { month: "—", totalHours: "0" };
    if (monthlyYearly.monthsSummary && monthlyYearly.monthsSummary.length > 0) {
      peakMonth = [...monthlyYearly.monthsSummary].sort((a, b) => parseFloat(b.totalHours) - parseFloat(a.totalHours))[0];
    }

    // Archetype calculation
    const totalAttempts = kpis.totalPlays + kpis.partialListens;
    const completionRate = totalAttempts > 0 ? ((kpis.totalPlays / totalAttempts) * 100) : 99.0;
    const playsPerTrack = kpis.uniqueTracks > 0 ? (kpis.totalPlays / kpis.uniqueTracks) : 1;

    let archetypeTitle = "The Sonic Architect";
    let archetypeDesc = `You completed ${completionRate.toFixed(1)}% of every track you started across ${kpis.uniqueTracks.toLocaleString()} songs. Your ${hourly.chronotype.toLowerCase()} rhythm peaks at ${hourly.peakHourFormatted}.`;

    if (completionRate >= 97.5) {
      archetypeTitle = "The Purist";
      archetypeDesc = `You finish ${completionRate.toFixed(1)}% of every track you start — almost never skipping. With ${playsPerTrack.toFixed(1)} plays per song, you savor albums deeply.`;
    } else if (playsPerTrack >= 4.5) {
      archetypeTitle = "The Devoted Loyalist";
      archetypeDesc = `Averaging ${playsPerTrack.toFixed(1)} plays per track across ${kpis.uniqueTracks.toLocaleString()} songs, you lock onto anthems and replay them relentlessly.`;
    } else if (kpis.uniqueTracks >= 400) {
      archetypeTitle = "The Horizon Explorer";
      archetypeDesc = `With ${kpis.uniqueTracks.toLocaleString()} distinct tracks and ${kpis.uniqueArtists.toLocaleString()} artists, your ${hourly.chronotype.toLowerCase()} sessions constantly discover new soundscapes.`;
    }

    return {
      yearLabel: /^\d{4}$/.test(String(yearLabel)) ? String(yearLabel) : "2026",
      kpis,
      hourly,
      topArtist,
      topArtistsList: artists.leaderboard.slice(0, 5),
      topSong,
      topSongsList: songs.topSongs.slice(0, 5),
      topRitual,
      topObsession,
      peakMonth,
      cultural: cultural.culturalDistribution.slice(0, 5),
      archetypeTitle,
      archetypeDesc,
      artMap: masterState.artMap || {},
      portraitMap: masterState.portraitMap || {},
      searchHistory: masterState.searchHistory || []
    };
  }

  async extractArtworkPalette() {
    const topUrl = artEngine.getTrackArtworkUrl(this.data.topSong, this.data.artMap, null, { size: "hd" });
    if (!topUrl || topUrl.startsWith("data:")) return;
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.referrerPolicy = "no-referrer";
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = topUrl;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, 16, 16);
      const px = ctx.getImageData(0, 0, 16, 16).data;
      const buckets = [];
      for (let i = 0; i < px.length; i += 16) {
        const r = px[i], g = px[i + 1], b = px[i + 2];
        if (r + g + b > 60 && r + g + b < 680) {
          buckets.push(`rgb(${r}, ${g}, ${b})`);
        }
      }
      if (buckets.length >= 2) {
        this.palette = [buckets[0], buckets[Math.floor(buckets.length / 2)], "#09090B"];
        this.applySlideGradient(this.currentSlide);
      }
    } catch (_) {
      // Fallback crimson/indigo palette if CORS blocks pixel reads
      this.palette = ["#FA243C", "#6366F1", "#1E1B4B"];
    }
  }

  applySlideGradient(idx) {
    const stage = document.getElementById("wrapped-stage");
    if (!stage) return;
    const shifts = [
      [this.palette[0], "#1D050A", "#09090B"],
      ["#FA243C", "#4C1D95", "#09090B"],
      [this.palette[0], this.palette[1], "#09090B"],
      ["#BE123C", "#1E1B4B", "#09090B"],
      [this.palette[1], "#FA243C", "#09090B"],
      ["#0F766E", "#FA243C", "#09090B"],
      ["#312E81", "#0F172A", "#09090B"],
      ["#7C3AED", "#EC4899", "#09090B"],
      ["#FA243C", "#0F172A", "#09090B"],
      ["#18181B", "#27272A", "#09090B"]
    ];
    const [c1, c2, c3] = shifts[idx % shifts.length];
    stage.style.setProperty("--story-c1", c1);
    stage.style.setProperty("--story-c2", c2);
    stage.style.setProperty("--story-c3", c3);
  }

  renderModal() {
    let modal = document.getElementById("wrapped-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "wrapped-modal";
      modal.className = "wrapped-overlay";
      document.body.appendChild(modal);
    }

    const d = this.data;
    const nonStopDays = (d.kpis.totalMs / 86400000).toFixed(1);
    const topSongArt = artEngine.getTrackArtworkUrl(d.topSong, d.artMap, null, { size: "hd" });
    const ritualArt = artEngine.getTrackArtworkUrl(d.topRitual, d.artMap);
    const obsessionArt = artEngine.getTrackArtworkUrl(d.topObsession, d.artMap);
    const ritualDays = d.topRitual.distinctDays || (d.topRitual.days ? Object.keys(d.topRitual.days).length : 1);

    let peakObsDate = "Single Day";
    if (d.topObsession.peakDate) {
      peakObsDate = d.topObsession.peakDate;
    } else if (d.topObsession.days) {
      let maxM = 0;
      for (const [dt, val] of Object.entries(d.topObsession.days)) {
        if ((val.ms || 0) > maxM) { maxM = val.ms; peakObsDate = dt; }
      }
    }

    modal.innerHTML = `
      <div class="wrapped-ambient-backdrop"></div>
      <div class="wrapped-stage" id="wrapped-stage">
        <!-- Segmented Progress Bars -->
        <div class="wrapped-progress-row">
          ${Array.from({ length: this.totalSlides }).map((_, i) => `
            <div class="wrapped-progress-track">
              <div class="wrapped-progress-fill" id="story-bar-${i}"></div>
            </div>
          `).join("")}
        </div>

        <!-- Top Controls -->
        <div class="wrapped-topbar">
          <div class="wrapped-brand">
            <span class="wrapped-brand-dot"></span>
            <span>MuStats • Replay '${d.yearLabel.slice(-2)}</span>
            <div class="wrapped-eq-bars" id="wrapped-eq-bars"><span></span><span></span><span></span><span></span></div>
          </div>
          <div class="wrapped-topbar-actions">
            <button class="wrapped-icon-btn" id="wrapped-mute-btn" title="Mute / Unmute Preview">🔊</button>
            <button class="wrapped-icon-btn" id="wrapped-close-btn" title="Close">✕</button>
          </div>
        </div>

        <!-- Slides Viewport -->
        <div class="wrapped-slides-viewport" id="wrapped-slides-viewport">
          <!-- Slide 0: Opening -->
          <div class="story-slide" id="story-slide-0">
            <div class="story-wave-ring"><span>🎧</span></div>
            <span class="story-kicker">REPLAY '${d.yearLabel.slice(-2)}</span>
            <h1 class="story-hero-title">Your ${d.yearLabel}<br/>in Sound.</h1>
            <p class="story-sub">${d.kpis.totalHoursFormatted} hours of pure listening, distilled into 10 moments.</p>
          </div>

          <!-- Slide 1: The Scale -->
          <div class="story-slide" id="story-slide-1">
            <span class="story-kicker">THE SCALE</span>
            <div class="story-big-num" data-count="${Math.round(parseFloat(d.kpis.totalHoursFormatted))}">${Math.round(parseFloat(d.kpis.totalHoursFormatted))}</div>
            <div class="story-unit">HOURS TRACKED (${d.kpis.minutes}m)</div>
            <div class="story-pill-highlight">≈ ${nonStopDays} non-stop days of music</div>
            <div class="story-stat-row">
              <div class="story-mini-box"><strong>${d.kpis.totalPlays.toLocaleString()}</strong><span>Plays</span></div>
              <div class="story-mini-box"><strong>${d.kpis.activeDaysCount} / ${d.kpis.daysInRange}</strong><span>Active Days (${d.kpis.activeDaysRatio}%)</span></div>
            </div>
          </div>

          <!-- Slide 2: #1 Anthem -->
          <div class="story-slide" id="story-slide-2">
            <span class="story-kicker">YOUR #1 ANTHEM</span>
            <div class="story-anthem-art-wrap">
              <img class="story-anthem-art story-blur-reveal" id="story-anthem-img" src="${topSongArt}" referrerpolicy="no-referrer" alt="" />
            </div>
            <h2 class="story-track-title">${d.topSong.title}</h2>
            <p class="story-track-artist">${d.topSong.artist}</p>
            <div class="story-pill-highlight">${(d.topSong.ms / 3600000).toFixed(1)} hrs • ${d.topSong.plays} plays</div>
          </div>

          <!-- Slide 3: Top 5 Songs -->
          <div class="story-slide" id="story-slide-3">
            <span class="story-kicker">TOP 5 SONGS</span>
            <h2 class="story-slide-heading">Your Heavy Rotation</h2>
            <div class="story-bar-list">
              ${d.topSongsList.map((t, i) => {
                const maxMs = d.topSongsList[0]?.ms || 1;
                const pct = Math.max(18, Math.round((t.ms / maxMs) * 100));
                const art = artEngine.getTrackArtworkUrl(t, d.artMap);
                return `
                  <div class="story-bar-item" data-song-idx="${i}">
                    <span class="story-bar-rank">${i + 1}</span>
                    <img class="story-bar-thumb" src="${art}" referrerpolicy="no-referrer" alt="" />
                    <div class="story-bar-meta">
                      <div class="story-bar-title">${t.title}</div>
                      <div class="story-bar-track"><div class="story-bar-fill" style="--target-w:${pct}%"></div></div>
                    </div>
                    <span class="story-bar-val">${t.plays}p</span>
                  </div>
                `;
              }).join("")}
            </div>
            <p class="story-hint-tap">Tap any song to preview</p>
          </div>

          <!-- Slide 4: #1 Artist & Top 5 Creators -->
          <div class="story-slide" id="story-slide-4">
            <span class="story-kicker">TOP CREATORS</span>
            <div class="story-top-artist-card">
              <img class="story-top-artist-img" id="story-top-artist-img" src="${artEngine.fallbackSvgUri}" referrerpolicy="no-referrer" alt="" />
              <div>
                <div class="story-kicker" style="margin-bottom:2px;">#1 ARTIST • ${d.topArtist.sharePercent}% SHARE</div>
                <h2 class="story-artist-name">${d.topArtist.name}</h2>
                <div class="story-sub" style="margin:0; font-size:12.5px;">${d.topArtist.hours}h • ${d.topArtist.plays} plays</div>
              </div>
            </div>
            <div class="story-compact-list">
              ${d.topArtistsList.slice(1, 5).map((a, i) => `
                <div class="story-compact-row">
                  <span>#${i + 2} ${a.name}</span>
                  <span>${a.hours}h</span>
                </div>
              `).join("")}
            </div>
          </div>

          <!-- Slide 5: Ritual vs Obsession -->
          <div class="story-slide" id="story-slide-5">
            <span class="story-kicker">SIGNATURE CONTRAST</span>
            <h2 class="story-slide-heading">Ritual vs. Obsession</h2>
            <div class="story-split-cards">
              <div class="story-contrast-card">
                <img src="${ritualArt}" referrerpolicy="no-referrer" alt="" />
                <div>
                  <span class="story-badge-green">🌿 #1 DAILY RITUAL</span>
                  <div class="story-contrast-title">${d.topRitual.title}</div>
                  <div class="story-contrast-sub">${ritualDays} distinct active days</div>
                </div>
              </div>
              <div class="story-contrast-card">
                <img src="${obsessionArt}" referrerpolicy="no-referrer" alt="" />
                <div>
                  <span class="story-badge-red">⚡ #1 OBSESSION</span>
                  <div class="story-contrast-title">${d.topObsession.title}</div>
                  <div class="story-contrast-sub">${d.topObsession.plays || 1} plays • Peak ${peakObsDate}</div>
                </div>
              </div>
            </div>
          </div>

          <!-- Slide 6: Chronotype & Rhythm -->
          <div class="story-slide" id="story-slide-6">
            <span class="story-kicker">CHRONOTYPE & RHYTHM</span>
            <div class="story-clock-glow">
              <div class="story-clock-hour">${d.hourly.peakHourFormatted}</div>
              <div class="story-clock-label">PEAK HOUR</div>
            </div>
            <h2 class="story-slide-heading" style="margin-top:16px;">${d.hourly.chronotype}</h2>
            <div class="story-stat-row" style="margin-top:14px;">
              <div class="story-mini-box"><strong>${d.peakMonth.month}</strong><span>Peak Month (${d.peakMonth.totalHours}h)</span></div>
              <div class="story-mini-box"><strong>${d.kpis.longestStreak} Days</strong><span>${d.kpis.longestStreakStart || ""} → ${d.kpis.longestStreakEnd || ""}</span></div>
            </div>
          </div>

          <!-- Slide 7: Sonic Worlds Aura -->
          <div class="story-slide" id="story-slide-7">
            <span class="story-kicker">SONIC WORLDS AURA</span>
            <h2 class="story-slide-heading">Your Musical Universe</h2>
            <div class="story-aura-orbs">
              ${d.cultural.slice(0, 3).map((w, idx) => `
                <div class="story-orb" style="--orb-c:${w.color}; --orb-s:${Math.max(76, 128 - idx * 20)}px;">
                  <strong>${w.percent}%</strong>
                  <span>${w.name.split("&")[0].trim()}</span>
                </div>
              `).join("")}
            </div>
            <div class="story-compact-list" style="margin-top:18px;">
              ${d.cultural.map(w => `
                <div class="story-compact-row">
                  <span><i style="background:${w.color};"></i>${w.name}</span>
                  <span>${w.percent}%</span>
                </div>
              `).join("")}
            </div>
          </div>

          <!-- Slide 8: Listening Archetype -->
          <div class="story-slide" id="story-slide-8">
            <span class="story-kicker">LISTENING ARCHETYPE</span>
            <div class="story-archetype-badge">✨</div>
            <h2 class="story-hero-title" style="font-size:30px;">${d.archetypeTitle}</h2>
            <p class="story-sub" style="max-width:340px;">${d.archetypeDesc}</p>
          </div>

          <!-- Slide 9: Shareable Summary Poster -->
          <div class="story-slide" id="story-slide-9">
            <span class="story-kicker">SHARE YOUR REPLAY</span>
            <div class="story-poster-preview-wrap">
              <canvas id="story-poster-canvas" width="540" height="960"></canvas>
            </div>
            <div class="story-theme-switcher" id="story-theme-switcher">
              ${Object.entries(STORY_THEMES).map(([k, t]) => `
                <button class="story-theme-pill ${k === this.posterTheme ? "active" : ""}" data-theme="${k}">${t.name}</button>
              `).join("")}
            </div>
            <div class="story-poster-actions">
              <button class="story-action-btn primary" id="wrapped-download-btn">⬇ Download PNG</button>
              <button class="story-action-btn" id="wrapped-share-btn">📤 Share</button>
            </div>
          </div>
        </div>
      </div>
    `;

    // Populate #1 artist portrait
    if (d.topArtist.name) {
      artEngine.getArtistPortrait(d.topArtist.name, d.searchHistory, d.portraitMap, d.topArtist.topTracks)
        .then(url => {
          const el = document.getElementById("story-top-artist-img");
          if (el && url) el.src = url;
        });
    }

    this.bindStageEvents();
  }

  bindStageEvents() {
    const closeBtn = document.getElementById("wrapped-close-btn");
    const muteBtn = document.getElementById("wrapped-mute-btn");
    const viewport = document.getElementById("wrapped-slides-viewport");

    if (closeBtn) closeBtn.onclick = e => { e.stopPropagation(); this.close(); };
    if (muteBtn) {
      muteBtn.onclick = e => {
        e.stopPropagation();
        this.isMuted = !this.isMuted;
        muteBtn.textContent = this.isMuted ? "🔇" : "🔊";
        if (pulsePlayer.audio) pulsePlayer.audio.muted = this.isMuted;
      };
    }

    // Tap left 30% / right 70%, press-and-hold to pause, swipe left/right
    let startX = 0;
    let startY = 0;
    if (viewport) {
      const startHold = () => {
        this._wasHold = false;
        this._holdTimer = setTimeout(() => {
          this._wasHold = true;
          this.isPaused = true;
        }, 180);
      };
      const endHold = () => {
        clearTimeout(this._holdTimer);
        if (this._wasHold) {
          this.isPaused = false;
          this.lastTick = performance.now();
        }
      };

      viewport.onmousedown = startHold;
      viewport.onmouseup = endHold;
      viewport.ontouchstart = e => {
        if (e.touches[0]) {
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
        }
        startHold();
      };
      viewport.ontouchend = e => {
        endHold();
        if (e.changedTouches[0] && !this._wasHold) {
          const dx = e.changedTouches[0].clientX - startX;
          const dy = e.changedTouches[0].clientY - startY;
          if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) this.nextSlide();
            else this.prevSlide();
          }
        }
      };

      viewport.onclick = e => {
        if (this._wasHold) return;
        if (e.target.closest("button") || e.target.closest(".story-bar-item") || e.target.closest("#story-theme-switcher")) return;
        if (this.currentSlide === 9) return; // Don't auto-skip on poster slide
        const rect = viewport.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;
        if (relX < 0.3) this.prevSlide();
        else this.nextSlide();
      };
    }

    // Top 5 songs tap-to-preview
    document.querySelectorAll(".story-bar-item[data-song-idx]").forEach(row => {
      row.onclick = e => {
        e.stopPropagation();
        const idx = parseInt(row.getAttribute("data-song-idx"), 10);
        const track = this.data.topSongsList[idx];
        if (track) this.playPreviewWithFade(track);
      };
    });

    // Poster theme & export
    document.querySelectorAll("#story-theme-switcher .story-theme-pill").forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        this.posterTheme = btn.getAttribute("data-theme");
        document.querySelectorAll("#story-theme-switcher .story-theme-pill").forEach(b => b.classList.toggle("active", b === btn));
        this.renderPosterCanvas(540, 960, document.getElementById("story-poster-canvas"));
      };
    });

    const dlBtn = document.getElementById("wrapped-download-btn");
    if (dlBtn) dlBtn.onclick = e => { e.stopPropagation(); this.downloadPoster(); };

    const shareBtn = document.getElementById("wrapped-share-btn");
    if (shareBtn) shareBtn.onclick = e => { e.stopPropagation(); this.sharePoster(); };
  }

  bindGlobalKeys() {
    this._keyHandler = e => {
      if (!this.isOpen) return;
      if (e.key === "Escape") this.close();
      else if (e.key === "ArrowRight") this.nextSlide();
      else if (e.key === "ArrowLeft") this.prevSlide();
      else if (e.key === " ") {
        e.preventDefault();
        this.isPaused = !this.isPaused;
        this.lastTick = performance.now();
      }
    };
    window.addEventListener("keydown", this._keyHandler);
  }

  playPreviewWithFade(track) {
    if (!track || this.isMuted) return;
    const art = artEngine.getTrackArtworkUrl(track, this.data.artMap);
    const previewUrl = this.data.artMap[track.id]?.previewUrl || null;
    if (!previewUrl || !pulsePlayer.audio) return;

    try {
      pulsePlayer.audio.volume = 0;
      pulsePlayer.playTrack(track, art, previewUrl);
      const eq = document.getElementById("wrapped-eq-bars");
      if (eq) eq.classList.add("playing");

      let vol = 0;
      const fade = setInterval(() => {
        vol = Math.min(0.85, vol + 0.1);
        if (pulsePlayer.audio) pulsePlayer.audio.volume = vol;
        if (vol >= 0.85) clearInterval(fade);
      }, 45);
    } catch (_) {}
  }

  showSlide(index) {
    if (index < 0) index = 0;
    if (index >= this.totalSlides) {
      this.close();
      return;
    }

    this.currentSlide = index;
    this.elapsedMs = 0;
    this.applySlideGradient(index);

    document.querySelectorAll(".story-slide").forEach((el, i) => {
      el.classList.toggle("active", i === index);
    });

    for (let i = 0; i < this.totalSlides; i++) {
      const bar = document.getElementById(`story-bar-${i}`);
      if (bar) bar.style.width = i < index ? "100%" : "0%";
    }

    // Count-up numbers on Slide 1
    if (index === 1) {
      const numEl = document.querySelector("#story-slide-1 .story-big-num");
      if (numEl) {
        const target = parseInt(numEl.getAttribute("data-count") || "0", 10);
        const t0 = performance.now();
        const step = now => {
          const p = Math.min(1, (now - t0) / 900);
          const eased = 1 - Math.pow(1 - p, 3);
          numEl.textContent = Math.round(target * eased).toLocaleString();
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }
    }

    // Auto-play 30s previews on Anthem, Top 5, Obsession slides
    if (index === 2) this.playPreviewWithFade(this.data.topSong);
    else if (index === 3) this.playPreviewWithFade(this.data.topSongsList[0]);
    else if (index === 5) this.playPreviewWithFade(this.data.topObsession);

    // Render Poster on Slide 9
    if (index === 9) {
      this.renderPosterCanvas(540, 960, document.getElementById("story-poster-canvas"));
    }

    cancelAnimationFrame(this.rafId);
    this.lastTick = performance.now();

    const tick = now => {
      if (!this.isOpen) return;
      if (!this.isPaused && this.currentSlide < 9) {
        this.elapsedMs += (now - this.lastTick);
        const pct = Math.min(100, (this.elapsedMs / this.slideDuration) * 100);
        const bar = document.getElementById(`story-bar-${this.currentSlide}`);
        if (bar) bar.style.width = `${pct}%`;
        if (this.elapsedMs >= this.slideDuration) {
          this.nextSlide();
          return;
        }
      }
      this.lastTick = now;
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  nextSlide() {
    if (this.currentSlide < this.totalSlides - 1) {
      this.showSlide(this.currentSlide + 1);
    } else {
      this.close();
    }
  }

  prevSlide() {
    if (this.currentSlide > 0) {
      this.showSlide(this.currentSlide - 1);
    } else {
      this.showSlide(0);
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

  async renderPosterCanvas(W = 1080, H = 1920, targetCanvas = null) {
    const canvas = targetCanvas || document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    const scale = W / 1080;
    const theme = STORY_THEMES[this.posterTheme] || STORY_THEMES.obsidian;
    const d = this.data;

    // Background Gradient
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, theme.bg1);
    grad.addColorStop(0.6, theme.bg2);
    grad.addColorStop(1, "#050507");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Ambient Glow
    const glow = ctx.createRadialGradient(W * 0.5, H * 0.25, 20 * scale, W * 0.5, H * 0.25, 520 * scale);
    glow.addColorStop(0, theme.accent + "44");
    glow.addColorStop(1, "transparent");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = "center";
    ctx.fillStyle = theme.accent2;
    ctx.font = `700 ${Math.round(28 * scale)}px Inter, sans-serif`;
    ctx.fillText(`MUSTATS • REPLAY '${d.yearLabel.slice(-2)}`, W / 2, 110 * scale);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${Math.round(78 * scale)}px Inter, sans-serif`;
    ctx.fillText(`${d.kpis.totalHoursFormatted} Hours`, W / 2, 210 * scale);

    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.font = `600 ${Math.round(30 * scale)}px Inter, sans-serif`;
    ctx.fillText(`${d.archetypeTitle} • Peak ${d.hourly.peakHourFormatted}`, W / 2, 265 * scale);

    // #1 Anthem Art (CORS-safe)
    const artSize = 360 * scale;
    const artX = (W - artSize) / 2;
    const artY = 320 * scale;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(artX, artY, artSize, artSize);
    try {
      const topUrl = artEngine.getTrackArtworkUrl(d.topSong, d.artMap, null, { size: "hd" });
      if (topUrl && !topUrl.startsWith("data:")) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.referrerPolicy = "no-referrer";
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
          img.src = topUrl;
        });
        ctx.drawImage(img, artX, artY, artSize, artSize);
      }
    } catch (_) {}

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `800 ${Math.round(40 * scale)}px Inter, sans-serif`;
    ctx.fillText(d.topSong.title.slice(0, 28), W / 2, 745 * scale);
    ctx.fillStyle = theme.accent2;
    ctx.font = `600 ${Math.round(28 * scale)}px Inter, sans-serif`;
    ctx.fillText(`#1 Anthem • ${d.topSong.artist.slice(0, 32)}`, W / 2, 792 * scale);

    // Two-column Top 5 Artists & Top 5 Songs
    ctx.textAlign = "left";
    const colY = 900 * scale;
    ctx.fillStyle = theme.accent2;
    ctx.font = `700 ${Math.round(24 * scale)}px Inter, sans-serif`;
    ctx.fillText("TOP ARTISTS", 90 * scale, colY);
    ctx.fillText("TOP SONGS", 560 * scale, colY);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `600 ${Math.round(26 * scale)}px Inter, sans-serif`;
    d.topArtistsList.forEach((a, i) => {
      ctx.fillText(`${i + 1}. ${a.name.slice(0, 18)}`, 90 * scale, colY + (56 + i * 52) * scale);
    });
    d.topSongsList.forEach((s, i) => {
      ctx.fillText(`${i + 1}. ${s.title.slice(0, 18)}`, 560 * scale, colY + (56 + i * 52) * scale);
    });

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    ctx.font = `600 ${Math.round(22 * scale)}px Inter, sans-serif`;
    ctx.fillText("mustats.observatory • Local-First Listening Archive", W / 2, H - 70 * scale);

    return canvas;
  }

  async downloadPoster() {
    const canvas = await this.renderPosterCanvas(1080, 1920);
    const link = document.createElement("a");
    link.download = `mustats-replay-${this.data.yearLabel}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  async sharePoster() {
    const canvas = await this.renderPosterCanvas(1080, 1920);
    canvas.toBlob(async blob => {
      if (!blob) return;
      const file = new File([blob], `mustats-replay-${this.data.yearLabel}.png`, { type: "image/png" });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ title: `My ${this.data.yearLabel} MuStats Replay`, files: [file] });
          return;
        } catch (_) {}
      }
      this.downloadPoster();
    }, "image/png");
  }
}

export const bitChordWrapped = new BitChordWrapped();
