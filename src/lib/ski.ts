import { weatherFirst } from "./carousel";
import { addDays, dayKey, parts, weekdayOf } from "./time";
import type { Ski, SkiDay, SkiReport, SkiSensor } from "./types";

/*
 * The home mountain, in ski season: its staff's morning report, its sensors,
 * and the snow to come. Which mountain is env (SKI_*, in ski-feed.ts), never
 * the repo: it says where the family lives. Everything here is pure, for the
 * server to shape and the TV to draw.
 */

const HOUR = 3_600_000;

/** The mountain is in season while it reports: a report within three days. */
export const SEASON_MS = 72 * HOUR;

/** In season: the mountain has reported lately, with snow on the ground (not a preseason note). */
export const inSeason = (ski: Ski | null | undefined, now: Date): ski is Ski =>
  Boolean(
    ski?.report &&
    now.getTime() - Date.parse(ski.report.at) < SEASON_MS &&
    (ski.report.base ?? 0) > 0,
  );

/**
 * Whether home may give the mountain a slide now: in season, and with
 * something to show. Before noon the report is enough; after, the forecast
 * is the whole page, so without one the slide is left out (never an empty page).
 */
export const skiCue = (ski: Ski | null | undefined, now: Date, timeZone: string): boolean =>
  inSeason(ski, now) && (weatherFirst(now.getTime(), timeZone) || Boolean(ski.days?.length));

/** A wall time ("2026-12-12 08:00:00") in a time zone, as an instant (ISO). */
export function wallTime(local: string, timeZone: string): string | undefined {
  const m = local.match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/);
  if (!m) return undefined;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  // The zone's offset at that moment, found by reading the guess back in the zone.
  const offset = (t: number) => {
    const p = parts(new Date(t), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t;
  };
  let t = asUtc - offset(asUtc);
  t = asUtc - offset(t);
  return new Date(t).toISOString();
}

const num = (text: string, label: string): number | undefined => {
  const m = text.match(new RegExp(`${label}:\\s*(-?\\d+(?:\\.\\d+)?)`, "i"));
  return m ? Math.round(Number(m[1])) : undefined;
};

// Paragraphs about the mountain, not the shop.
const SELLS =
  /season pass|passholder|\bpass(es)? (are |is )?on sale|\bsale\b|ticket|caf[eé]|menu|lunch|lesson|rental|https?:|\]\(/i;
const TERRAIN =
  /\b(snow|groom|cord|lift|trail|runs?\b|terrain|wind(?!ow)|powder|track|open|hold|coverage|chair)|\d″|\binch/i;
export const EXCERPT_MAX = 280;
const HOLD = /\b(wind|weather) holds?\b|\bon (a )?(wind |weather )?hold\b/i;

/** The report's words as the TV sets them: degrees, inches, ellipses, no markdown. */
export function tidy(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/-?\d+\s*\*\s*C\s*\/\s*(-?\d+)\s*\*\s*F/gi, "$1°")
    .replace(/(-?\d+)\s*\*\s*F\s*\/\s*-?\d+\s*\*\s*C/gi, "$1°")
    .replace(/(-?\d+)\s*\*\s*F\b/gi, "$1°")
    .replace(/(\d)"/g, "$1″")
    .replace(/"([^"]*)"/g, "“$1”")
    .replace(/\.\.\./g, "…")
    .replace(/\s+/g, " ")
    .trim();
}

// Periods that don't end a sentence: abbreviations ("10 a.m.", "No. 5") and decimals ("3.5").
const ABBR = /\b(a\.m|p\.m|Mt|St|Dr|Jr|No|vs|approx|ft)\.|\d\.\d/gi;
// A one-dot leader stands in for their periods while the sentences are found.
const DOT = "․";

const sentences = (p: string) =>
  (p.replace(ABBR, (m) => m.replaceAll(".", DOT)).match(/[^.!?…]+(?:[.!?…]+["”’)]?|$)\s*/g) ?? [])
    .map((s) => s.trim().replaceAll(DOT, "."))
    .filter(Boolean);

/** The written report's paragraphs about the mountain: none that sells, no back matter. */
function parasOf(written: string): string[] {
  const paras: string[] = [];
  for (const block of written.split(/\n\s*\n/)) {
    const b = block.trim();
    if (!b) continue;
    // A heading ("**Parking:**") starts the back matter.
    if (/^\*\*[^*]+:\*\*$/.test(b)) break;
    // A date line ("**Monday, January 4th 7:00 a.m.**").
    if (/^\*\*[^*]+\*\*$/.test(b)) continue;
    if (!SELLS.test(b)) paras.push(b);
  }
  return paras;
}

/** The first of them about the snow and the terrain. */
export const terrainOf = (written: string): string | undefined =>
  parasOf(written).find((p) => TERRAIN.test(p));

/** The most leaves the report is turned through: the gist, not the whole. */
export const MAX_LEAVES = 5;

/**
 * The written report as leaves the page turns through, each a sentence or two
 * up to EXCERPT_MAX: every sentence about the snow and the terrain, from all
 * its paragraphs about the mountain, in order (the page shows the temperature
 * already, and a greeting says nothing); the first sentence alone if none is.
 */
export function leavesOf(written: string, max = EXCERPT_MAX): string[] {
  const paras = parasOf(written);
  const first = terrainOf(written);
  if (!first) return [];
  const about = (s: string) => TERRAIN.test(s.replace(/snow temp\w*/i, ""));
  // From the first paragraph about the mountain on.
  const all = paras.slice(paras.indexOf(first)).flatMap((p) => sentences(tidy(p)));
  const keep = all.filter(about);
  const leaves: string[] = [];
  for (const s of keep.length ? keep : all.slice(0, 1)) {
    const cut = s.length > max ? `${s.slice(0, max - 3).replace(/\s+\S*$/, "")}…` : s;
    const last = leaves.at(-1);
    if (last && last.length + 1 + cut.length <= max) leaves[leaves.length - 1] = `${last} ${cut}`;
    else if (leaves.length < MAX_LEAVES) leaves.push(cut);
    else break;
  }
  return leaves;
}

/** Each leaf is up half a minute, asked for (DOCTRINE §3): time to read it from the couch. */
export const LEAF_MS = 30_000;

/**
 * Which leaf shows: on a home slide, one per visit, held (each visit the
 * next); asked for, one every half minute from the asking, round again.
 */
export function leafAt(count: number, o: { visit?: number; since: number; now: number }): number {
  if (count <= 0) return 0;
  const k = o.visit ?? Math.floor(Math.max(o.now - o.since, 0) / LEAF_MS);
  return ((k % count) + count) % count;
}

/** The report's first leaf (it now may reach past the first paragraph about the mountain). */
export const excerptOf = (written: string, max = EXCERPT_MAX): string | undefined =>
  leavesOf(written, max)[0];

/** The report, from the resort's plain-text feed. Undefined if it isn't one. */
export function parseReport(text: string, timeZone: string): SkiReport | undefined {
  const published = text.match(/Published Date:\s*([\d-]+ [\d:]+)/i)?.[1];
  const at = published && wallTime(published, timeZone);
  if (!at) return undefined;
  const written = text.split(/Written Report Information:/i)[1] ?? "";
  const report: SkiReport = {
    at,
    author: text.match(/Author:\s*([^\n]+)/i)?.[1]?.trim() || undefined,
    new24: num(text, "24 Hour Total") ?? num(text, "Reported snow amount"),
    new48: num(text, "48 Hour Total"),
    week: num(text, "7 Day Total"),
    base: num(text, "Base Depth"),
    season: num(text, "Season Total"),
    ...((leaves) => (leaves.length ? { excerpt: leaves[0], leaves } : {}))(leavesOf(written)),
    // Only where the staff speak of the mountain, and only a real hold ("holding up well" isn't).
    hold: parasOf(written).some((p) => HOLD.test(p)) || undefined,
  };
  return report;
}

/** The sensors' table ("| top | 16.6 | WSW | 11.2 | 17.7 |"), by name. */
export function parseSensors(text: string): Record<string, SkiSensor> {
  const out: Record<string, SkiSensor> = {};
  for (const line of text.split("\n")) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 6) continue;
    const [, name, temp, dir, lo, hi] = cells;
    const t = Number(temp);
    if (!name || !Number.isFinite(t) || temp === "") continue;
    out[name] = {
      temp: Math.round(t),
      dir: /^[NSEW]{1,3}$/.test(dir) ? dir : undefined,
      lo: Math.max(0, Math.round(Number(lo) || 0)),
      hi: Math.max(0, Math.round(Number(hi) || 0)),
    };
  }
  return out;
}

type Hourly = {
  time: string[];
  snowfall: (number | null)[];
  precipitation: (number | null)[];
  /** Feet above sea level (ski-feed.ts asks in inches, which brings feet). */
  freezing_level_height: (number | null)[];
};
type Daily = {
  time: string[];
  weather_code: (number | null)[];
  temperature_2m_max: (number | null)[];
  wind_gusts_10m_max: (number | null)[];
};

/**
 * The forecast as ski days: each day's snow from 4 p.m. the day before to
 * 4 p.m. (tonight's storm is tomorrow's powder), and where rain reaches:
 * below the freezing level, if that sits on the mountain (base to summit, feet).
 */
export function skiDays(
  hourly: Hourly,
  daily: Daily,
  feet: { base: number; summit: number } | null,
): SkiDay[] {
  const days: SkiDay[] = [];
  daily.time.forEach((date, i) => {
    const prev = addDays(date, -1);
    let snow = 0;
    let level = -Infinity;
    let hours = 0;
    hourly.time.forEach((t, j) => {
      const d = t.slice(0, 10);
      const h = Number(t.slice(11, 13));
      if (!((d === prev && h >= 17) || (d === date && h <= 16))) return;
      hours++;
      snow += hourly.snowfall[j] ?? 0;
      // Rain falls only while it's wet: the freezing level then.
      if ((hourly.precipitation[j] ?? 0) >= 0.02)
        level = Math.max(level, hourly.freezing_level_height[j] ?? -Infinity);
    });
    const code = daily.weather_code[i];
    const high = daily.temperature_2m_max[i];
    // A day the forecast only half covers (its evening before is missing) is left out.
    if (hours < 20 || code == null || high == null) return;
    const day: SkiDay = {
      date,
      snow: Math.round(snow * 10) / 10,
      high: Math.round(high),
      code,
      gust: Math.round(daily.wind_gusts_10m_max[i] ?? 0),
    };
    if (feet && level > feet.base)
      day.rain = level >= feet.summit ? "all" : Math.round(level / 500) * 500;
    days.push(day);
  });
  return days;
}

/** Inches of snow as written on the page: none, under one, or whole. */
export const inches = (n: number): string => (n < 0.1 ? "" : n < 1 ? "<1″" : `${Math.round(n)}″`);

const list = (xs: string[]) =>
  xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")}, and ${xs.at(-1)}`;

/** Strong enough to hold the upper lifts. */
export const GUSTY = 45;

/**
 * The days ahead in a sentence, for skiers: a storm, a powder day, rain to
 * the summit, a few inches, wind up top, or none. `today` names the days.
 */
export function skiLine(days: SkiDay[], today: string): string {
  if (!days.length) return "";
  const name = (k: string) =>
    k === today ? "today" : k === addDays(today, 1) ? "tomorrow" : weekdayOf(k);
  const snow = days.map((d) => Math.round(d.snow));
  const total = snow.reduce((a, b) => a + b, 0);
  const m = snow.indexOf(Math.max(...snow));
  const snowy = days.filter((_, i) => snow[i] >= 1);
  if (total >= 24) {
    return `A big storm: about ${total} inches by ${name(snowy.at(-1)!.date)}, the most ${name(days[m].date)}.`;
  }
  if (snow[m] >= 6) {
    const more = days.slice(m + 1).find((_, i) => snow[m + 1 + i] >= 2);
    // Today's has fallen; another day's falls the night before.
    const when = days[m].date === today ? "" : " by morning";
    return `Powder ${name(days[m].date)}: about ${snow[m]} inches${when}${more ? `, more ${name(more.date)}` : ""}.`;
  }
  const soaked = days.find((d) => d.rain === "all");
  if (soaked) {
    return `Rain to the summit ${name(soaked.date)}${total >= 1 ? `; about ${total} ${total === 1 ? "inch" : "inches"} of snow in all` : ""}.`;
  }
  if (total >= 2) {
    const which = list(snowy.map((d) => name(d.date)));
    return total >= 8
      ? `Snow ${which}: about ${total} inches in all.`
      : `A few inches ${which}: about ${total} in all.`;
  }
  const windy = days.find((d) => d.gust >= GUSTY);
  if (windy) return `Dry, with strong wind up top ${name(windy.date)}: upper lifts may wait.`;
  const cold = days.every((d) => d.high < 25);
  return `No new snow through ${name(days.at(-1)!.date)}${cold ? ", and cold" : ""}.`;
}

/** A sensor's wind in words: "calm", "north wind 14 to 19 mph", "west wind 8 mph". */
export function windWords(s: SkiSensor): string {
  if (s.hi < 3) return "calm";
  const dir = s.dir ? `${COMPASS[s.dir] ?? s.dir.toLowerCase()} wind` : "wind";
  return s.hi - s.lo < 3 ? `${dir} ${s.hi} mph` : `${dir} ${s.lo} to ${s.hi} mph`;
}

const COMPASS: Record<string, string> = {
  N: "north",
  NNE: "north-northeast",
  NE: "northeast",
  ENE: "east-northeast",
  E: "east",
  ESE: "east-southeast",
  SE: "southeast",
  SSE: "south-southeast",
  S: "south",
  SSW: "south-southwest",
  SW: "southwest",
  WSW: "west-southwest",
  W: "west",
  WNW: "west-northwest",
  NW: "northwest",
  NNW: "north-northwest",
};

/** The report is the morning's: published today, by the family's clock. */
export const reportToday = (r: SkiReport | null, today: string, timeZone: string) =>
  Boolean(r && dayKey(new Date(r.at), timeZone) === today);
