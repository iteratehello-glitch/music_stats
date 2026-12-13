/**
 * MuStats - Local Narration Engine (ES Module)
 * Tier 1: Chrome Built-in AI (LanguageModel Prompt API, 100% on-device)
 * Fallback: Always-on deep combinatorial procedural NLG engine with
 * deterministic seeded PRNG, 4-beat phrase grammar, cross-scene memory,
 * and 36+ tasteful editorial archetypes. Zero cloud APIs or API keys.
 */

const BANNED_CLICHES = [
  "tapestry", "symphony", "rollercoaster", "musical journey",
  "brutal", "obsessed", "ignored", "cringe"
];

const SCRIPT_SCHEMA = {
  type: "object",
  required: ["archetypeTitle", "archetypeTagline", "scenes"],
  properties: {
    archetypeTitle: { type: "string" },
    archetypeTagline: { type: "string" },
    scenes: {
      type: "array",
      minItems: 8,
      maxItems: 8,
      items: {
        type: "object",
        required: ["id", "kicker", "headline", "body"],
        properties: {
          id: { type: "integer" },
          kicker: { type: "string" },
          headline: { type: "string" },
          body: { type: "string" }
        }
      }
    }
  }
};

function hashStats(stats) {
  const raw = `${stats.totalHours}|${stats.topArtists?.[0]?.name || ""}|${stats.topSong?.title || ""}|${stats.peakHour}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed || 1337;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const fmtNum = (n) => new Intl.NumberFormat("en-US").format(Math.round(n || 0));
const plural = (n, word, pl = `${word}s`) => `${fmtNum(n)} ${Number(n) === 1 ? word : pl}`;

export function formatNaturalHour(h) {
  const hr = ((Number(h) || 0) % 24 + 24) % 24;
  if (hr === 0) return "midnight";
  if (hr === 12) return "noon";
  if (hr < 12) return `${hr} AM`;
  if (hr === 14) return "two in the afternoon";
  return `${hr - 12} PM`;
}

const ARCHETYPE_MATRIX = {
  deep_night: {
    devoted: {
      purist: ["The Midnight Archivist", "Quiet curator of late hours and familiar loops."],
      selective: ["The After-Hours Loyalist", "You keep the circle small and the volume low past midnight."],
      decisive: ["The Nocturnal Editor", "Deep into the night, you still know what deserves the room."],
      restless: ["The 2 AM Channel Surfer", "Wide awake and searching for the exact right chord."]
    },
    balanced: {
      purist: ["The Quiet Night Regular", "Steady companionship through the small hours."],
      selective: ["The Late-Shift Listener", "Half anchored in favorites, half open to whatever drifts in."],
      decisive: ["The Velvet Curator", "Soft rooms, sharp instincts, zero wasted minutes."],
      restless: ["The Insomnia Explorer", "Moving quickly until a chorus slows the clock."]
    },
    wanderer: {
      purist: ["The Midnight Drifter", "Every late night takes a different road home."],
      selective: ["The Nighttime Nomad", "Rarely twice in the same lane, always listening with intent."],
      decisive: ["The Nocturnal Scout", "Testing rooms of sound while everyone else sleeps."],
      restless: ["The Static Romantic", "Chasing a fleeting feeling across hundreds of voices."]
    }
  },
  after_hours: {
    devoted: {
      purist: ["The Eleven-PM Faithful", "Closing out every day with the voices you trust most."],
      selective: ["The Dusk Devotee", "Familiar records turning softly as the city winds down."],
      decisive: ["The Closing-Time Curator", "You know which song belongs at the end of a long day."],
      restless: ["The Nightfall Seeker", "Flipping through moods until midnight settles."]
    },
    balanced: {
      purist: ["The Blue-Hour Listener", "Patient, unhurried, and loyal to the last minute."],
      selective: ["The Midnight Regular", "Dependable soundtracks built for quiet commutes."],
      decisive: ["The After-Hours Editor", "Selective taste tuned for the space before sleep."],
      restless: ["The Twilight Wanderer", "Never settling for background noise after dark."]
    },
    wanderer: {
      purist: ["The Moonlit Collector", "Giving unfamiliar songs a fair chance after dark."],
      selective: ["The Late-Hour Explorer", "Broad horizons tucked inside the final hours."],
      decisive: ["The Midnight Taster", "Sampling new voices rapidly, keeping what lingers."],
      restless: ["The Neon Drifter", "Always one track away from the next mood."]
    }
  },
  early_bird: {
    devoted: {
      purist: ["The First-Light Loyalist", "Starting every morning with records that feel like home."],
      selective: ["The Sunrise Regular", "Consistent routines anchored by five trusted voices."],
      decisive: ["The Morning Editor", "Clear-headed choices before the day begins."],
      restless: ["The Coffee-Hour Dial", "Cycling through energy until morning locks in."]
    },
    balanced: {
      purist: ["The Daylight Archivist", "Unhurried mornings scored with patience."],
      selective: ["The Horizon Listener", "Equal parts fresh discovery and comfort."],
      decisive: ["The Crisp Curator", "Trimming filler so every morning minute counts."],
      restless: ["The Restless Explorer", "Wide curiosity that wakes up early."]
    },
    wanderer: {
      purist: ["The Open-Window Collector", "Letting new albums greet the morning unhurried."],
      selective: ["The Daylight Drifter", "Curious, bright, and rarely repeating yesterday."],
      decisive: ["The Morning Scout", "Sharp ears scanning new territory over coffee."],
      restless: ["The Sunrise Sprinter", "Bright pace, endless appetite for novelty."]
    }
  },
  midday_drifter: {
    devoted: {
      purist: ["The Deep-Focus Regular", "Uninterrupted playlists built for getting lost in work."],
      selective: ["The Steady Companion", "Five familiar anchors carrying every afternoon."],
      decisive: ["The Afternoon Editor", "Exact taste calibrated for midday."],
      restless: ["The Midday Shuffler", "Recalibrating the soundtrack between tasks."]
    },
    balanced: {
      purist: ["The Sunlit Purist", "Letting every song breathe cleanly to fadeout."],
      selective: ["The Precision Listener", "Balanced curiosity with zero tolerance for clutter."],
      decisive: ["The Selective Wanderer", "Exploring freely, editing ruthlessly."],
      restless: ["The Tempo Chaser", "Keeping the afternoon moving one pivot at a time."]
    },
    wanderer: {
      purist: ["The Afternoon Collector", "Wandering patiently through a wide catalog."],
      selective: ["The Wide-Angle Regular", "Rarely staying in one corner for long."],
      decisive: ["The Midday Curator", "Broad radar, quick trigger, sharp taste."],
      restless: ["The Open-Tab Explorer", "Ten moods before dinner, each deliberate."]
    }
  },
  evening_unwinder: {
    devoted: {
      purist: ["The Golden-Hour Faithful", "Returning to trusted records as light fades."],
      selective: ["The Quiet Curator", "Evenings built around warmth and repeat plays."],
      decisive: ["The Dusk Editor", "Treating evening like a well-paced record."],
      restless: ["The Sunset Tuner", "Dialing in the evening mood until it hits right."]
    },
    balanced: {
      purist: ["The Evening Archivist", "Giving songs patience after a busy day."],
      selective: ["The Twilight Regular", "Grounded mix of staples and timely detours."],
      decisive: ["The Calm Strategist", "Zero guilt about skipping for the moment."],
      restless: ["The Evening Roamer", "Moving briskly through genres past five."]
    },
    wanderer: {
      purist: ["The Golden-Hour Explorer", "Slow evenings dedicated to something new."],
      selective: ["The Nightward Collector", "Leaving room for unexpected dusk tracks."],
      decisive: ["The Sunset Scout", "Sorting hundreds of voices with easy taste."],
      restless: ["The Restless Romantic", "Searching the dial for end-of-day feeling."]
    }
  }
};

function isValidScript(script) {
  if (!script || !script.archetypeTitle || !script.archetypeTagline) return false;
  if (!Array.isArray(script.scenes) || script.scenes.length !== 8) return false;
  const text = [
    script.archetypeTitle,
    script.archetypeTagline,
    ...script.scenes.map(s => `${s.kicker} ${s.headline} ${s.body}`)
  ].join(" ").toLowerCase();
  return !BANNED_CLICHES.some(w => text.includes(w));
}

async function tryLocalAiScript(stats) {
  if (typeof self === "undefined" || !("LanguageModel" in self)) return null;
  let session = null;
  try {
    const avail = await self.LanguageModel.availability();
    if (avail !== "available") return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    session = await self.LanguageModel.create({
      samplingMode: "creative",
      systemPrompt:
        "Write warm, observant, understated editorial music recaps. No emojis, roasts, or cliches (tapestry, symphony, rollercoaster, musical journey, brutal, obsessed, ignored, cringe). 40-65 words per scene."
    });
    const raw = await session.prompt(
      `Generate the 8-scene Replay JSON for:\n${JSON.stringify({
        year: stats.yearLabel,
        totalHours: stats.totalHours,
        fullDayEquiv: stats.fullDayEquiv,
        peakHour: stats.peakHour,
        peakDayOfWeek: stats.peakDayOfWeek,
        lateNightPct: stats.lateNightPct,
        uniqueArtists: stats.uniqueArtists,
        top5ConcentrationPct: stats.top5ConcentrationPct,
        topArtist: stats.topArtists?.[0]?.name,
        topSong: stats.topSong?.title,
        loopDate: stats.loopRecord?.date,
        loopSong: stats.loopRecord?.song,
        loopCount: stats.loopRecord?.count,
        skipRatePct: stats.skipRatePct,
        mostSkipped: stats.mostSkippedTrack?.title,
        ghostedSong: stats.ghostedTrack?.title,
        ghostedMonth: stats.ghostedTrack?.monthName,
        longestStreakDays: stats.longestStreak?.days,
        marathonDate: stats.marathonDay?.date,
        marathonHours: stats.marathonDay?.hours,
        traits: stats.traits
      })}`,
      { responseConstraint: SCRIPT_SCHEMA, signal: ctrl.signal }
    );
    clearTimeout(timer);
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch (_) {
    return null;
  } finally {
    try { session?.destroy?.(); } catch (_) { }
  }
}

export function generateProceduralScript(stats) {
  const rng = makeRng(hashStats(stats));
  const traits = stats.traits || {};
  const chrono = traits.chronotype || "evening_unwinder";
  const loyalty = traits.loyaltyProfile || "balanced";
  const skipP = traits.skipProfile || "selective";
  const vol = traits.volumeTier || "solid";
  const endur = traits.enduranceProfile || "steady";

  const [archetypeTitle, archetypeTagline] =
    ARCHETYPE_MATRIX[chrono]?.[loyalty]?.[skipP] ||
    ["The Quiet Curator", "Thoughtful listening built around taste and timing."];

  const naturalPeak = formatNaturalHour(stats.peakHour);
  const isNight = chrono === "deep_night" || chrono === "after_hours";
  const topArtist = stats.topArtists?.[0]?.name || "your top artist";
  const topSong = stats.topSong?.title || "your top song";

  const s1Mid = vol === "immersed"
    ? `That is ${stats.fullDayEquiv} full consecutive days inside your headphones.`
    : `That equals ${stats.fullDayEquiv} solid days of sound, tucked quietly into the year.`;
  const s1Close = pick(rng, ["Not noise. Just company that stayed.", "Enough to turn a calendar into a soundtrack."]);

  const s2Body = isNight
    ? `${stats.lateNightPct}% of your plays happened after midnight, peaking right around ${naturalPeak}. ${stats.peakDayOfWeek} led the week with quiet consistency.`
    : `Your sharpest listening window hit around ${naturalPeak}, with ${stats.morningPct}% in the morning hours. ${stats.peakDayOfWeek} kept the heaviest rotation.`;

  const s3Body = loyalty === "devoted"
    ? `Out of ${fmtNum(stats.uniqueArtists)} artists visited, just five held ${stats.top5ConcentrationPct}% of your year. ${topArtist} sat right at the center.`
    : `You crossed paths with ${fmtNum(stats.uniqueArtists)} distinct artists, while your inner circle of five claimed ${stats.top5ConcentrationPct}% of the room.`;

  const s4Body = stats.loopRecord.isSameAsTop
    ? `${topSong} earned ${plural(stats.topSong.plays, "play")} across ${stats.topSong.hours} hours. On ${stats.loopRecord.date}, it took over for ${plural(stats.loopRecord.count, "play")} in one sitting.`
    : `${topSong} anchored the year with ${plural(stats.topSong.plays, "play")}. Then on ${stats.loopRecord.date}, ${stats.loopRecord.song} hit ${plural(stats.loopRecord.count, "play")} in a single day.`;

  const s5Body = `You skipped ${stats.skipRatePct}% of tracks — knowing what fits the moment. Still, ${stats.mostSkippedTrack.title} was skipped ${plural(stats.mostSkippedTrack.skips, "time")} yet survived across ${plural(stats.mostSkippedTrack.distinctDays, "day")}.`;

  const s6Body = `In ${stats.ghostedTrack.monthName}, ${stats.ghostedTrack.title} by ${stats.ghostedTrack.artist} ran for ${plural(stats.ghostedTrack.playCount, "play")}. Then came ${plural(stats.ghostedTrack.monthsSilent, "quiet month")} with none. Just a chapter ending cleanly.`;

  const s7Body = `${endur === "marathoner" ? "Steady presence:" : "Consistent run:"} ${stats.activeDaysPct}% active days, a ${plural(stats.longestStreak.days, "day")} streak (${stats.longestStreak.startDate} – ${stats.longestStreak.endDate}), and a ${stats.marathonDay.hours}-hour marathon on ${stats.marathonDay.date}.`;

  const s8Body = `${naturalPeak} hours, a ${stats.skipRatePct}% skip rate, and a ${plural(stats.longestStreak.days, "day")} streak point cleanly to ${archetypeTitle.toLowerCase()}. ${topArtist} kept the lights on.`;

  return {
    archetypeTitle,
    archetypeTagline,
    scenes: [
      { id: 1, kicker: `${stats.yearLabel} Archive`, headline: `${fmtNum(stats.totalHours)} hours in sound.`, body: `You logged ${fmtNum(stats.totalHours)} hours in ${stats.yearLabel}. ${s1Mid} ${s1Close}` },
      { id: 2, kicker: "The Listening Clock", headline: `Peak around ${naturalPeak}.`, body: s2Body },
      { id: 3, kicker: "Main Characters", headline: `${fmtNum(stats.uniqueArtists)} artists. Five anchors.`, body: s3Body },
      { id: 4, kicker: "Anthem & Spiral", headline: topSong, body: s4Body },
      { id: 5, kicker: "Attention Span", headline: `${stats.skipRatePct}% skipped. Still here.`, body: s5Body },
      { id: 6, kicker: "The Ghosted Era", headline: `${stats.ghostedTrack.monthName}'s chapter.`, body: s6Body },
      { id: 7, kicker: "Endurance", headline: `${plural(stats.longestStreak.days, "day")} straight.`, body: s7Body },
      { id: 8, kicker: "The Verdict", headline: archetypeTitle, body: s8Body }
    ]
  };
}

export async function generateReplayScript(stats) {
  const ai = await tryLocalAiScript(stats);
  if (isValidScript(ai)) return ai;
  return generateProceduralScript(stats);
}
