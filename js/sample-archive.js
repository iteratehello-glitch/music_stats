/**
 * MuStats - MNC-Grade Keynote Demo Archive Generator
 * Generates a realistic, deterministic multi-year library (Jan 2025 – Dec 2026)
 * in < 120ms purely in memory — NEVER overwrites IndexedDB.
 * Real global catalog tracks/artists across India, US, Japan, South Korea, and UK
 * so art-engine.js resolves real album covers, portraits, genres, and 30s previews.
 */

function makeSeededRng(seed = 20261213) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CATALOG = [
  // India (core duos: Pritam × Arijit Singh, Pritam × Shreya Ghoshal, Arijit Singh × Mithoon)
  { id: "d1", title: "Tum Hi Ho", artist: "Mithoon & Arijit Singh", primaryArtist: "Arijit Singh", artists: ["Mithoon", "Arijit Singh"], album: "Aashiqui 2", dur: 262000, weight: 18 },
  { id: "d2", title: "Channa Mereya", artist: "Pritam & Arijit Singh", primaryArtist: "Pritam", artists: ["Pritam", "Arijit Singh"], album: "Ae Dil Hai Mushkil", dur: 289000, weight: 16 },
  { id: "d3", title: "Kesariya", artist: "Pritam & Arijit Singh", primaryArtist: "Pritam", artists: ["Pritam", "Arijit Singh"], album: "Brahmastra", dur: 268000, weight: 15 },
  { id: "d4", title: "Tere Hawale", artist: "Pritam, Arijit Singh & Shreya Ghoshal", primaryArtist: "Pritam", artists: ["Pritam", "Arijit Singh", "Shreya Ghoshal"], album: "Laal Singh Chaddha", dur: 346000, weight: 14 },
  { id: "d5", title: "Ve Kamleya", artist: "Pritam, Arijit Singh & Shreya Ghoshal", primaryArtist: "Pritam", artists: ["Pritam", "Arijit Singh", "Shreya Ghoshal"], album: "Rocky Aur Rani Kii Prem Kahaani", dur: 247000, weight: 13 },
  { id: "d6", title: "Phir Bhi Tumko Chaahunga", artist: "Mithoon & Arijit Singh", primaryArtist: "Mithoon", artists: ["Mithoon", "Arijit Singh"], album: "Half Girlfriend", dur: 351000, weight: 11 },
  { id: "d7", title: "Rasiya", artist: "Pritam & Shreya Ghoshal", primaryArtist: "Pritam", artists: ["Pritam", "Shreya Ghoshal"], album: "Brahmastra", dur: 265000, weight: 10 },
  { id: "d8", title: "Agar Tum Saath Ho", artist: "A.R. Rahman & Arijit Singh", primaryArtist: "A.R. Rahman", artists: ["A.R. Rahman", "Arijit Singh"], album: "Tamasha", dur: 341000, weight: 12 },

  // United States
  { id: "d9", title: "Blinding Lights", artist: "The Weeknd", primaryArtist: "The Weeknd", artists: ["The Weeknd"], album: "After Hours", dur: 200000, weight: 13 },
  { id: "d10", title: "Pink + White", artist: "Frank Ocean", primaryArtist: "Frank Ocean", artists: ["Frank Ocean"], album: "Blonde", dur: 184000, weight: 11 },
  { id: "d11", title: "Self Control", artist: "Frank Ocean", primaryArtist: "Frank Ocean", artists: ["Frank Ocean"], album: "Blonde", dur: 249000, weight: 10 },
  { id: "d12", title: "BIRDS OF A FEATHER", artist: "Billie Eilish", primaryArtist: "Billie Eilish", artists: ["Billie Eilish"], album: "HIT ME HARD AND SOFT", dur: 210000, weight: 12 },
  { id: "d13", title: "luther", artist: "Kendrick Lamar & SZA", primaryArtist: "Kendrick Lamar", artists: ["Kendrick Lamar", "SZA"], album: "GNX", dur: 177000, weight: 9 },

  // Japan
  { id: "d14", title: "Yoru ni Kakeru", artist: "YOASOBI", primaryArtist: "YOASOBI", artists: ["YOASOBI"], album: "THE BOOK", dur: 261000, weight: 11 },
  { id: "d15", title: "Kick Back", artist: "Kenshi Yonezu", primaryArtist: "Kenshi Yonezu", artists: ["Kenshi Yonezu"], album: "LOST CORNER", dur: 193000, weight: 9 },
  { id: "d16", title: "Gurenge", artist: "LiSA", primaryArtist: "LiSA", artists: ["LiSA"], album: "LEO-NiNE", dur: 238000, weight: 8 },

  // South Korea
  { id: "d17", title: "Ditto", artist: "NewJeans", primaryArtist: "NewJeans", artists: ["NewJeans"], album: "OMG", dur: 185000, weight: 9 },
  { id: "d18", title: "Spring Day", artist: "BTS", primaryArtist: "BTS", artists: ["BTS"], album: "You Never Walk Alone", dur: 274000, weight: 8 },

  // United Kingdom
  { id: "d19", title: "505", artist: "Arctic Monkeys", primaryArtist: "Arctic Monkeys", artists: ["Arctic Monkeys"], album: "Favourite Worst Nightmare", dur: 253000, weight: 10 },
  { id: "d20", title: "Creep", artist: "Radiohead", primaryArtist: "Radiohead", artists: ["Radiohead"], album: "Pablo Honey", dur: 238000, weight: 7 }
];

export function generateDemoArchiveState() {
  const rng = makeSeededRng(20261213);
  const start = new Date("2025-01-01T00:00:00");
  const end = new Date("2026-12-12T00:00:00");

  const trackMap = new Map();
  CATALOG.forEach(t => {
    trackMap.set(t.id, {
      ...t,
      plays: 0,
      skips: 0,
      ms: 0,
      days: {},
      last: 0
    });
  });

  // Deliberate Ghosted Era track (played 24 times in April 2026, 0 times May–Dec 2026)
  const ghostId = "d21";
  trackMap.set(ghostId, {
    id: ghostId,
    title: "Apocalypse",
    artist: "Cigarettes After Sex",
    primaryArtist: "Cigarettes After Sex",
    artists: ["Cigarettes After Sex"],
    album: "Cigarettes After Sex",
    dur: 290000,
    plays: 0,
    skips: 0,
    ms: 0,
    days: {},
    last: 0
  });

  const dayLedger = {};
  const monthlyMap = new Map();
  const history = [];

  const totalWeight = CATALOG.reduce((s, t) => s + t.weight, 0);
  const pickTrack = () => {
    let r = rng() * totalWeight;
    for (const t of CATALOG) {
      r -= t.weight;
      if (r <= 0) return t;
    }
    return CATALOG[0];
  };

  // Circadian hour weights (morning commute bump + late-night peak 11 PM – 1 AM)
  const hourWeights = [
    12, 9, 5, 2, 1, 1, 2, 5, 8, 7, 5, 4,
    5, 6, 6, 5, 6, 8, 9, 10, 11, 12, 14, 15
  ];
  const hourSum = hourWeights.reduce((a, b) => a + b, 0);
  const pickHour = () => {
    let r = rng() * hourSum;
    for (let h = 0; h < 24; h++) {
      r -= hourWeights[h];
      if (r <= 0) return h;
    }
    return 23;
  };

  const addPlay = (dateStr, trackId, isSkip = false, forceMs = null, forceHour = null) => {
    const tr = trackMap.get(trackId);
    if (!tr) return;
    const ms = forceMs ?? (isSkip ? 14000 : tr.dur);
    const hr = forceHour ?? pickHour();
    const ts = new Date(`${dateStr}T${String(hr).padStart(2, "0")}:15:00`).getTime();

    tr.ms += ms;
    if (isSkip) tr.skips += 1;
    else tr.plays += 1;
    if (ts > tr.last) tr.last = ts;

    if (!tr.days[dateStr]) tr.days[dateStr] = { plays: 0, ms: 0, skips: 0 };
    tr.days[dateStr].ms += ms;
    if (isSkip) tr.days[dateStr].skips += 1;
    else tr.days[dateStr].plays += 1;

    if (!dayLedger[dateStr]) dayLedger[dateStr] = { date: dateStr, ms: 0, plays: 0 };
    dayLedger[dateStr].ms += ms;
    if (!isSkip) dayLedger[dateStr].plays += 1;

    const ym = dateStr.slice(0, 7);
    const mKey = `${ym}||${trackId}`;
    let mRec = monthlyMap.get(mKey);
    if (!mRec) {
      mRec = { month: ym, trackId, ms: 0, plays: 0, last: 0, days: {} };
      monthlyMap.set(mKey, mRec);
    }
    mRec.ms += ms;
    if (!isSkip) mRec.plays += 1;
    if (ts > mRec.last) mRec.last = ts;
    if (!mRec.days[dateStr]) mRec.days[dateStr] = { plays: 0, ms: 0 };
    mRec.days[dateStr].ms += ms;
    if (!isSkip) mRec.days[dateStr].plays += 1;

    if (history.length < 4000) {
      history.push({ key: tr.id, title: tr.title, artist: tr.artist, album: tr.album, ts, ms });
    }
  };

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const dateStr = d.toISOString().slice(0, 10);
    // Guarantee a 47-day consecutive streak (2026-06-01 -> 2026-07-17)
    const inStreak = dateStr >= "2026-06-01" && dateStr <= "2026-07-17";
    const active = inStreak || rng() < 0.78;
    if (!active) continue;

    const isWeekend = d.getDay() === 0 || d.getDay() === 6;
    const basePlays = isWeekend ? 22 + Math.floor(rng() * 14) : 14 + Math.floor(rng() * 12);

    for (let i = 0; i < basePlays; i++) {
      const t = pickTrack();
      const isSkip = rng() < 0.094;
      addPlay(dateStr, t.id, isSkip);
    }
  }

  // Deliberate Single-Day Loop: 19 plays of Tum Hi Ho on March 14, 2026
  for (let i = 0; i < 19; i++) {
    addPlay("2026-03-14", "d1", false, 262000, i % 4 === 0 ? 1 : 23);
  }

  // Deliberate Ghosted Era: 24 plays of Apocalypse in April 2026, 0 May–Dec 2026
  for (let d = 2; d <= 25; d++) {
    addPlay(`2026-04-${String(d).padStart(2, "0")}`, ghostId, false, 290000, 0);
  }

  // Deliberate Marathon Day: 6.8 hours on August 22, 2026
  for (let i = 0; i < 82; i++) {
    const t = CATALOG[i % 8];
    addPlay("2026-08-22", t.id, false, 298000);
  }

  // Deliberate Most-Skipped-Yet-Kept Track (Self Control)
  for (let d = 3; d <= 28; d += 2) {
    addPlay(`2026-05-${String(d).padStart(2, "0")}`, "d11", true, 12000);
    addPlay(`2026-09-${String(d).padStart(2, "0")}`, "d11", true, 12000);
  }

  return {
    isDemo: true,
    watermark: "2026-12-12T23:59:00.000Z",
    lastUpdated: "2026-12-12T23:59:00.000Z",
    tracks: Array.from(trackMap.values()).filter(t => t.plays > 0 || t.skips > 0),
    monthly: Array.from(monthlyMap.values()),
    dayLedger,
    history,
    artMap: {},
    portraitMap: {},
    searchHistory: [],
    syncLog: []
  };
}
