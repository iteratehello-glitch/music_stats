/**
 * MuStats - Centralized Human-Readable Date, Number, Duration & Pluralization Formatters
 */

const numFmt = new Intl.NumberFormat("en-US");

export function formatNumber(n) {
  return numFmt.format(Number(n) || 0);
}

export function pluralize(count, singular, plural = null) {
  const n = Number(count) || 0;
  const word = n === 1 ? singular : (plural || `${singular}s`);
  return `${formatNumber(n)} ${word}`;
}

export function formatDurationSmart(ms) {
  const totalMs = Number(ms) || 0;
  if (totalMs <= 0) return "—";
  const totalMins = Math.floor(totalMs / 60000);
  if (totalMins < 1) return "< 1m";
  if (totalMins < 60) return `${totalMins}m`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${formatNumber(hrs)}h ${mins}m`;
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatMonthLabel(raw, style = "short", hideYear = false) {
  if (!raw || raw === "all") return style === "full" ? "All Months" : "All";
  let y, m;
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}/.test(s)) {
    [y, m] = s.split("-").map(Number);
  } else if (/^\d{2}[-/]\d{2}$/.test(s)) {
    [m, y] = s.split(/[-/]/).map(Number);
    y += 2000;
  } else {
    return s;
  }
  const name = style === "full" ? MONTHS_FULL[m - 1] : MONTHS_SHORT[m - 1];
  if (!name) return s;
  if (hideYear) return name;
  return style === "full" ? `${name} ${y}` : `${name} '${String(y).slice(-2)}`;
}

export function formatMonthFull(monthStr) {
  return formatMonthLabel(monthStr, "full", false);
}

export function formatMonthCompact(monthStr, singleYearScoped = false) {
  return formatMonthLabel(monthStr, "short", singleYearScoped);
}

export function formatDateFull(dateStr) {
  if (!dateStr) return "—";
  const [y, m, day] = String(dateStr).split("-").map(Number);
  if (!y || !m || !day) return String(dateStr);
  const d = new Date(Date.UTC(y, m - 1, day));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

export function formatDateCompact(dateStr) {
  if (!dateStr) return "—";
  const [y, m, day] = String(dateStr).split("-").map(Number);
  if (!y || !m || !day) return String(dateStr);
  const d = new Date(Date.UTC(y, m - 1, day));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

let _timeFormat = "12h";

export function setTimeFormatPreference(fmt) {
  _timeFormat = fmt === "24h" ? "24h" : "12h";
}

export function formatHour12(hour24) {
  const h = ((Number(hour24) || 0) % 24 + 24) % 24;
  if (_timeFormat === "24h") return `${String(h).padStart(2, "0")}:00`;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}
