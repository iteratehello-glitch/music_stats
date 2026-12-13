/**
 * MuStats - User Profile, Theme (Light/Dark + Primary & Multicolored) & Data Settings Store
 */

const STORAGE_KEY = "mustats_settings_v1";

export const ACCENT_PRESETS = [
  { id: "crimson", label: "Apple Crimson", hex: "#FA243C" },
  { id: "indigo", label: "Electric Indigo", hex: "#6366F1" },
  { id: "emerald", label: "Emerald", hex: "#10B981" },
  { id: "amber", label: "Sunset Amber", hex: "#F59E0B" },
  { id: "cyan", label: "Sky Cyan", hex: "#06B6D4" },
  { id: "violet", label: "Royal Violet", hex: "#A855F7" },
  { id: "custom", label: "Custom Color", hex: "#EC4899" },
  { id: "multi", label: "Multicolored", hex: "#FA243C", isMulti: true }
];

export const MULTI_SPECTRUM = [
  "#FA243C", // Crimson
  "#F59E0B", // Amber
  "#10B981", // Emerald
  "#06B6D4", // Cyan
  "#6366F1", // Indigo
  "#EC4899"  // Rose-Magenta
];

export const DEFAULT_SETTINGS = {
  profile: {
    name: "",
    age: "",
    favoriteGenre: "",
    bio: ""
  },
  theme: {
    mode: "dark",
    accent: "crimson",
    customColor: "#FA243C"
  },
  data: {
    rankBy: "hours",       // "hours" | "plays"
    creditMode: "primary", // "primary" | "all"
    timeFormat: "12h",     // "12h" | "24h"
    mergeDuplicates: false,
    excludePartials: false,
    reducedMotion: false
  }
};

function clamp255(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function normalizeHex(hex, fallback = "#FA243C") {
  if (typeof hex !== "string") return fallback;
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean.split("").map(c => c + c).join("").toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  return fallback;
}

export function hexToRgb(hex) {
  const norm = normalizeHex(hex);
  const num = parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function mixHex(hexA, hexB, weightB) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const r = clamp255(a.r * (1 - w) + b.r * w);
  const g = clamp255(a.g * (1 - w) + b.g * w);
  const bl = clamp255(a.b * (1 - w) + b.b * w);
  return `#${[r, g, bl].map(v => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function mergeDeep(base, patch) {
  const out = structuredClone(base);
  if (!patch || typeof patch !== "object") return out;
  for (const section of ["profile", "theme", "data"]) {
    if (patch[section] && typeof patch[section] === "object") {
      out[section] = { ...out[section], ...patch[section] };
    }
  }
  return out;
}

class SettingsManager {
  constructor() {
    this._settings = this.load();
  }

  load() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      if (!raw) return structuredClone(DEFAULT_SETTINGS);
      const parsed = JSON.parse(raw);
      return mergeDeep(DEFAULT_SETTINGS, parsed);
    } catch (_) {
      return structuredClone(DEFAULT_SETTINGS);
    }
  }

  get() {
    return this._settings;
  }

  save() {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this._settings));
      }
    } catch (_) {}
  }

  update(patch) {
    this._settings = mergeDeep(this._settings, patch);
    this.save();
    this.applyToDOM();
    return this._settings;
  }

  reset() {
    this._settings = structuredClone(DEFAULT_SETTINGS);
    this.save();
    this.applyToDOM();
    return this._settings;
  }

  getActiveHex() {
    const { accent, customColor } = this._settings.theme;
    if (accent === "custom") return normalizeHex(customColor, "#EC4899");
    const found = ACCENT_PRESETS.find(p => p.id === accent);
    return found ? found.hex : "#FA243C";
  }

  applyToDOM() {
    if (typeof document === "undefined") return;
    const s = this._settings;
    const root = document.documentElement;
    const mode = s.theme.mode === "light" ? "light" : "dark";
    const accent = s.theme.accent || "crimson";
    const hex = this.getActiveHex();
    const { r, g, b } = hexToRgb(hex);

    const hoverHex = mode === "light" ? mixHex(hex, "#000000", 0.14) : mixHex(hex, "#FFFFFF", 0.16);
    const roseHex = mode === "light" ? mixHex(hex, "#0F172A", 0.1) : mixHex(hex, "#FFFFFF", 0.28);
    const coralHex = mode === "light" ? mixHex(hex, "#FFFFFF", 0.12) : mixHex(hex, "#FFFFFF", 0.36);
    const blushHex = mode === "light" ? mixHex(hex, "#FFFFFF", 0.55) : mixHex(hex, "#FFFFFF", 0.68);

    root.setAttribute("data-theme", mode);
    root.setAttribute("data-accent", accent);
    root.classList.toggle("reduce-motion", Boolean(s.data.reducedMotion));

    root.style.setProperty("--accent-crimson", hex);
    root.style.setProperty("--accent-crimson-hover", hoverHex);
    root.style.setProperty("--accent-crimson-glow", `rgba(${r}, ${g}, ${b}, ${mode === "light" ? 0.28 : 0.42})`);
    root.style.setProperty("--accent-rose", roseHex);
    root.style.setProperty("--accent-coral", coralHex);
    root.style.setProperty("--accent-blush", blushHex);
    root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", mode === "light" ? "#F4F5F8" : "#09090B");
    }

    if (typeof window !== "undefined") {
      window.__mustatsSettings = s;
    }
  }

  getThemePalette() {
    const s = this._settings;
    const isLight = s.theme.mode === "light";
    const isMulti = s.theme.accent === "multi";
    const accent = this.getActiveHex();
    const { r, g, b } = hexToRgb(accent);
    const accentRose = isLight ? mixHex(accent, "#0F172A", 0.1) : mixHex(accent, "#FFFFFF", 0.28);
    const accentDark = mixHex(accent, "#09090B", 0.65);

    return {
      isLight,
      isMulti,
      accent,
      accentRgb: `${r}, ${g}, ${b}`,
      accentRose,
      accentDark,
      multiPalette: MULTI_SPECTRUM,
      gridColor: isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.05)",
      tickColor: isLight ? "rgba(15, 23, 42, 0.62)" : "rgba(255, 255, 255, 0.48)",
      labelColor: isLight ? "rgba(15, 23, 42, 0.78)" : "rgba(255, 255, 255, 0.68)",
      tooltipBg: isLight ? "rgba(255, 255, 255, 0.98)" : "rgba(24, 24, 27, 0.96)",
      tooltipBorder: isLight ? "rgba(15, 23, 42, 0.14)" : "rgba(255, 255, 255, 0.14)",
      tooltipTitle: isLight ? "#0F172A" : "#FFFFFF",
      tooltipBody: isLight ? "#334155" : "#E4E4E7",
      borderSurface: isLight ? "#F4F5F8" : "#09090B",
      mapOcean0: isLight ? "#E8EDF5" : "#08090F",
      mapOcean1: isLight ? "#DCE3EE" : "#030407",
      mapLand: isLight ? "#CBD5E1" : "#151822",
      mapLandBorder: isLight ? "#94A3B8" : "#242938"
    };
  }
}

export const settingsManager = new SettingsManager();
settingsManager.applyToDOM();
