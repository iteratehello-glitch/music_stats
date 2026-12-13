/**
 * BitChord Pulse - Autonomous Full-HD Cover Art & Artist Portrait Engine
 * Upscales Google/YT images, repairs broken Android file:/// paths via iTunes API,
 * resolves artist portraits via Search History & Deezer JSONP, and generates 2x2 luxury mosaics.
 */

import { pulseDB } from "./db.js";
import { cleanTrackTitle } from "./sanitizer.js";

class ArtEngine {
  constructor() {
    this.trackConcurrencyLimit = 4;
    this.artistConcurrencyLimit = 6;
    this.activeTrackWorkers = 0;
    this.activeArtistWorkers = 0;
    this.trackQueue = [];
    this.artistQueue = [];
    this.inFlightTrackSearches = new Set();
    this.inFlightArtistSearches = new Set();
    this.failedTrackSearches = this.loadNegCache("mustats_neg_tracks_v1");
    this.failedArtistSearches = this.loadNegCache("mustats_neg_artists_v1");
    this.subscribers = new Map(); // trackId -> Set of callback functions
    this.artistSubscribers = new Map(); // artistName -> Set of callback functions
    this.fallbackSvgUri = this.createDefaultFallbackSvg();
    if (typeof window !== "undefined") {
      window.__mustatsFallbackArt = this.fallbackSvgUri;
    }
  }

  loadNegCache(storageKey) {
    const set = new Set();
    if (typeof localStorage === "undefined") return set;
    try {
      const raw = localStorage.getItem(storageKey);
      if (!raw) return set;
      const parsed = JSON.parse(raw);
      const now = Date.now();
      const ttl = 7 * 24 * 60 * 60 * 1000; // 7-day TTL
      for (const [id, ts] of Object.entries(parsed)) {
        if (now - ts < ttl) set.add(id);
      }
    } catch (_) {}
    return set;
  }

  markFailed(storageKey, set, id) {
    if (!id) return;
    set.add(id);
    if (typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[id] = Date.now();
      localStorage.setItem(storageKey, JSON.stringify(parsed));
    } catch (_) {}
  }

  createDefaultFallbackSvg() {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#22131a"/><stop offset="100%" stop-color="#0f0f15"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><circle cx="100" cy="100" r="56" fill="none" stroke="rgba(250,36,60,0.35)" stroke-width="3"/><circle cx="100" cy="100" r="18" fill="rgba(250,36,60,0.5)"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  /**
   * Upscales or resizes Google/YouTube content images to target square dimensions
   */
  upscaleGoogleImageUrl(url, sizePx = 400) {
    if (!url || typeof url !== "string") return null;

    if (
      url.includes("googleusercontent.com") ||
      url.includes("yt3.ggpht.com") ||
      url.includes("lh3.googleusercontent.com")
    ) {
      if (/=w\d+-h\d+/.test(url)) {
        return url.replace(/=w\d+-h\d+[^?]*/, `=w${sizePx}-h${sizePx}-l90-rj`);
      }
      if (/=s\d+/.test(url)) {
        return url.replace(/=s\d+[^?]*/, `=s${sizePx}-c-k-c0x00ffffff-no-rj`);
      }
    }
    return url;
  }

  /**
   * Fast, synchronous resolver for track artwork.
   * Returns an immediate appropriately-sized image URL (Google/YT or YouTube MQ fallback),
   * and queues an iTunes search in background if needed.
   */
  getTrackArtworkUrl(track, artCache = {}, onEnriched = null, options = {}) {
    if (!track) return this.fallbackSvgUri;

    const sizePx = options.size === "hd" ? 800 : 240;
    const trackId = track.id;

    // Check memory/IndexedDB cache first
    if (trackId && artCache && artCache[trackId] && artCache[trackId].hdArt) {
      const cached = artCache[trackId].hdArt;
      return options.size === "hd" ? cached : (this.upscaleGoogleImageUrl(cached, sizePx) || cached);
    }

    const rawArt = track.art || track.coverArt;

    // Rule A: Google / YT usercontent resizing
    if (
      rawArt &&
      (rawArt.includes("googleusercontent.com") || rawArt.includes("yt3.ggpht.com")) &&
      !rawArt.startsWith("file://")
    ) {
      return this.upscaleGoogleImageUrl(rawArt, sizePx);
    }

    // If valid web URL other than file:/// or letterboxed hqdefault.jpg
    if (rawArt && rawArt.startsWith("http") && !rawArt.includes("hqdefault.jpg")) {
      return rawArt;
    }

    // Rule B: Broken Android file:/// URI or null
    // Use 16:9 mqdefault.jpg (no black letterbox bars, fast 320x180) as immediate fallback
    const ytId = track.ytVideoId || (/^[a-zA-Z0-9_-]{11}$/.test(String(trackId || "")) ? trackId : "");
    const ytFallback = ytId ? `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg` : this.fallbackSvgUri;

    // Queue for iTunes enrichment in background (even if onEnriched is null, DOM attributes will update!)
    if (trackId && !this.failedTrackSearches.has(trackId)) {
      if (onEnriched) {
        this.subscribeTrack(trackId, onEnriched);
      }
      this.queueTrackEnrichment(track, artCache);
    }

    return ytFallback;
  }

  /**
   * Subscribe to DOM updates when an HD artwork finishes resolving
   */
  subscribeTrack(trackId, callback) {
    if (!this.subscribers.has(trackId)) {
      this.subscribers.set(trackId, new Set());
    }
    this.subscribers.get(trackId).add(callback);
  }

  /**
   * Notifies subscribers of an updated HD artwork
   */
  notifyTrackSubscribers(trackId, hdArt, previewUrl) {
    if (this.subscribers.has(trackId)) {
      for (const cb of this.subscribers.get(trackId)) {
        try {
          cb(hdArt, previewUrl);
        } catch (e) {
          console.error("Art subscriber error", e);
        }
      }
      this.subscribers.delete(trackId);
    }

    // Update any img elements with data-track-id="${trackId}"
    if (typeof document !== "undefined") {
      const elements = document.querySelectorAll(`[data-track-art="${trackId}"]`);
      elements.forEach(el => {
        if (el.tagName === "IMG") {
          el.src = hdArt;
        } else {
          el.style.backgroundImage = `url('${hdArt}')`;
        }
      });
    }
  }

  /**
   * Queues a track for background iTunes enrichment
   */
  queueTrackEnrichment(track, artCache = null) {
    if (!track || !track.id) return;
    if (this.inFlightTrackSearches.has(track.id) || this.failedTrackSearches.has(track.id)) return;

    this.inFlightTrackSearches.add(track.id);
    this.trackQueue.push({ track, artCache });
    this.processTrackQueue();
  }

  /**
   * Processes concurrent track enrichment workers
   */
  async processTrackQueue() {
    if (this.activeTrackWorkers >= this.trackConcurrencyLimit || this.trackQueue.length === 0) {
      return;
    }

    this.activeTrackWorkers++;
    const item = this.trackQueue.shift();

    try {
      await this.enrichTrackArtwork(item.track, item.artCache);
    } catch (e) {
      // Ignore transient lookup failures
    } finally {
      this.inFlightTrackSearches.delete(item.track.id);
      this.activeTrackWorkers--;
      this.processTrackQueue();
    }
  }

  /**
   * Enriches a track using iTunes Search API (CORS enabled)
   */
  async enrichTrackArtwork(track, artCache = null) {
    const cleanTitle = cleanTrackTitle(track.title);
    const artist = track.primaryArtist || (track.artist ? track.artist.split(",")[0] : "");
    const searchTerm = `${cleanTitle} ${artist}`.trim();
    if (!searchTerm) {
      this.markFailed("mustats_neg_tracks_v1", this.failedTrackSearches, track.id);
      return null;
    }

    try {
      const url = `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&entity=song&limit=1`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();

      if (json.resultCount > 0 && json.results[0].artworkUrl100) {
        const hdArt = json.results[0].artworkUrl100.replace("100x100bb.jpg", "600x600bb.jpg");
        const previewUrl = json.results[0].previewUrl || null;
        const genre = json.results[0].primaryGenreName || null;

        if (artCache) {
          artCache[track.id] = { hdArt, previewUrl, genre };
        }
        await pulseDB.cacheArt(track.id, hdArt, previewUrl);
        this.notifyTrackSubscribers(track.id, hdArt, previewUrl);
        return { hdArt, previewUrl, genre };
      } else {
        this.markFailed("mustats_neg_tracks_v1", this.failedTrackSearches, track.id);
      }
    } catch (err) {
      this.markFailed("mustats_neg_tracks_v1", this.failedTrackSearches, track.id);
    }
    return null;
  }

  /**
   * Resolves artist portrait using 3-tier priority:
   * Priority 1: IndexedDB / Memory cache & Search history matching
   * Priority 2: Deezer JSONP API (updates portraitMap & DOM in place)
   * Priority 3: Top track album artwork or luxury SVG mosaic avatar
   */
  async getArtistPortrait(artistName, searchHistory = [], portraitMap = {}, topTracks = [], onEnriched = null) {
    if (!artistName) return this.fallbackSvgUri;
    const cleanName = artistName.trim();

    if (portraitMap && portraitMap[cleanName]) {
      return this.upscaleGoogleImageUrl(portraitMap[cleanName], 400) || portraitMap[cleanName];
    }

    // Priority 1: Check parsed search_history for ARTIST entity
    const searchMatch = (searchHistory || []).find(
      s => s.entityType === "ARTIST" && s.title && s.title.toLowerCase() === cleanName.toLowerCase()
    );
    if (searchMatch && searchMatch.artworkUrl) {
      const hdPortrait = this.upscaleGoogleImageUrl(searchMatch.artworkUrl, 400);
      if (hdPortrait) {
        if (portraitMap) portraitMap[cleanName] = hdPortrait;
        await pulseDB.cacheArtistPortrait(cleanName, hdPortrait, "search_history");
        return hdPortrait;
      }
    }

    // Immediate crisp fallback: top track art if http, else SVG mosaic
    const topTrack = Array.isArray(topTracks) && topTracks.length > 0 ? topTracks[0] : null;
    const immediateFallback = (topTrack && topTrack.art && topTrack.art.startsWith("http") && !topTrack.art.includes("hqdefault.jpg"))
      ? this.upscaleGoogleImageUrl(topTrack.art, 300)
      : this.createMosaicAvatarSvg(cleanName, topTracks);

    // Queue Deezer JSONP lookup in background if not already failed
    if (!this.failedArtistSearches.has(cleanName)) {
      if (onEnriched) {
        this.subscribeArtist(cleanName, onEnriched);
      }
      this.queueArtistEnrichment(cleanName, topTracks, portraitMap);
    }

    return immediateFallback;
  }

  /**
   * Queue artist enrichment
   */
  queueArtistEnrichment(artistName, topTracks = [], portraitMap = null) {
    if (!artistName || this.inFlightArtistSearches.has(artistName) || this.failedArtistSearches.has(artistName)) return;
    this.inFlightArtistSearches.add(artistName);
    this.artistQueue.push({ artistName, topTracks, portraitMap });
    this.processArtistQueue();
  }

  async processArtistQueue() {
    if (this.activeArtistWorkers >= this.artistConcurrencyLimit || this.artistQueue.length === 0) {
      return;
    }

    this.activeArtistWorkers++;
    const item = this.artistQueue.shift();

    try {
      await this.enrichArtistPortrait(item.artistName, item.topTracks, item.portraitMap);
    } catch (e) {
      // Ignore
    } finally {
      this.inFlightArtistSearches.delete(item.artistName);
      this.activeArtistWorkers--;
      this.processArtistQueue();
    }
  }

  /**
   * Fetch artist portrait using Deezer JSONP API (bypasses browser CORS cleanly)
   */
  async enrichArtistPortrait(artistName, topTracks = [], portraitMap = null) {
    return new Promise(resolve => {
      const callbackName = `deezer_cb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
      const script = document.createElement("script");
      const timeout = setTimeout(() => {
        cleanup();
        this.markFailed("mustats_neg_artists_v1", this.failedArtistSearches, artistName);
        resolve(null);
      }, 3500);

      const cleanup = () => {
        clearTimeout(timeout);
        delete window[callbackName];
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      window[callbackName] = async data => {
        cleanup();
        if (data && data.data && data.data.length > 0) {
          const artist = data.data[0];
          const portraitUrl =
            artist.picture_medium ||
            artist.picture_big ||
            artist.picture_xl ||
            artist.picture;

          if (portraitUrl) {
            if (portraitMap) portraitMap[artistName] = portraitUrl;
            await pulseDB.cacheArtistPortrait(artistName, portraitUrl, "deezer");
            this.notifyArtistSubscribers(artistName, portraitUrl);
            resolve(portraitUrl);
            return;
          }
        }
        this.markFailed("mustats_neg_artists_v1", this.failedArtistSearches, artistName);
        resolve(null);
      };

      script.src = `https://api.deezer.com/search/artist?q=${encodeURIComponent(
        artistName
      )}&limit=1&output=jsonp&callback=${callbackName}`;
      script.onerror = () => {
        cleanup();
        this.markFailed("mustats_neg_artists_v1", this.failedArtistSearches, artistName);
        resolve(null);
      };

      document.head.appendChild(script);
    });
  }

  /**
   * Subscribes to artist portrait updates
   */
  subscribeArtist(artistName, callback) {
    if (!this.artistSubscribers.has(artistName)) {
      this.artistSubscribers.set(artistName, new Set());
    }
    this.artistSubscribers.get(artistName).add(callback);
  }

  /**
   * Notify artist subscribers
   */
  notifyArtistSubscribers(artistName, portraitUrl) {
    if (this.artistSubscribers.has(artistName)) {
      for (const cb of this.artistSubscribers.get(artistName)) {
        try {
          cb(portraitUrl);
        } catch (e) {
          console.error("Artist subscriber error", e);
        }
      }
      this.artistSubscribers.delete(artistName);
    }

    // Update any element with data-artist-portrait="${artistName}"
    if (typeof document !== "undefined") {
      const elements = document.querySelectorAll(
        `[data-artist-portrait="${encodeURIComponent(artistName)}"]`
      );
      elements.forEach(el => {
        if (el.tagName === "IMG") {
          el.src = portraitUrl;
        } else {
          el.style.backgroundImage = `url('${portraitUrl}')`;
        }
      });
    }
  }

  /**
   * Priority 3: Dynamic 2x2 luxury album mosaic avatar SVG
   * Generates a vinyl mosaic using top tracks' artwork
   */
  createMosaicAvatarSvg(artistName, topTracks = []) {
    const initials = (artistName || "A")
      .split(" ")
      .slice(0, 2)
      .map(w => w[0])
      .join("")
      .toUpperCase();

    // Elegant gradient background with initials
    const gradients = [
      ["#8b5cf6", "#ec4899"],
      ["#3b82f6", "#10b981"],
      ["#f59e0b", "#ef4444"],
      ["#06b6d4", "#3b82f6"],
      ["#6366f1", "#d946ef"]
    ];

    // Pick consistent gradient based on string hash
    let hash = 0;
    for (let i = 0; i < artistName.length; i++) {
      hash = artistName.charCodeAt(i) + ((hash << 5) - hash);
    }
    const pair = gradients[Math.abs(hash) % gradients.length];

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%">
        <defs>
          <linearGradient id="grad-${hash}" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="${pair[0]}" />
            <stop offset="100%" stop-color="${pair[1]}" />
          </linearGradient>
          <radialGradient id="vinylShine" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="rgba(255,255,255,0.15)"/>
            <stop offset="60%" stop-color="transparent"/>
            <stop offset="100%" stop-color="rgba(0,0,0,0.5)"/>
          </radialGradient>
        </defs>
        <rect width="400" height="400" fill="url(#grad-${hash})"/>
        <circle cx="200" cy="200" r="180" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="2"/>
        <circle cx="200" cy="200" r="140" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5"/>
        <circle cx="200" cy="200" r="100" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="1.5"/>
        <circle cx="200" cy="200" r="60" fill="rgba(0,0,0,0.4)"/>
        <rect width="400" height="400" fill="url(#vinylShine)"/>
        <text x="200" y="215" text-anchor="middle" dominant-baseline="middle" font-family="'Outfit', -apple-system, sans-serif" font-size="64" font-weight="700" fill="#ffffff" letter-spacing="2">${initials}</text>
      </svg>
    `.trim();

    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }
}

export const artEngine = new ArtEngine();

