import { SKI_EVERY, weatherFirst, type Slide } from "./carousel";
import { addDays, dayKey, parts, weekdayOf } from "./time";
import { z } from "zod";
import type { Ski, SkiDay, SkiLift, SkiMap, SkiReport, SkiSensor } from "./types";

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

// Sentences about anything but the snow: selling, the lodge, events, instructions.
const ASIDE_SENTENCE =
  /(season|day|ski|lift) pass|pass(es)? (are|is)\b|buy|passholder|\bsale\b|ticket|\bshop|caf[eé]|menu|lunch|lesson|rental|\bdemos?\b|retail|deadline|reservation|waiver|polic(y|ies)|parking|shuttle|restroom|celebrat|giveaway|\bDJ\b|\btoast\b|banner|first chair|https?:|\]\(|(found|click|shop|book|sign up)\b.*\bhere\b|do not enter|check the|be sure|please (review|adhere|visit|remember)|exercise caution|in control/i;
// A paragraph or section the staff set aside by its label ("Heads Up:", "Lodge Hours:", "Parking:").
const ASIDE_LABEL =
  /^[^.:!?]{0,30}\b(be advised|amenities|reminders?|parking|uphill|polic(y|ies)|notice|important|heads up|events?|lodging|dining|food|shop|deals?|safety|announcements?|know before|hours|tickets?|guest services)\b[^.:!?]{0,30}:/i;
// An update's time stamp ("7:00am Update:", "8:00am -"): the page's header gives the hour.
const STAMP = /^\d{1,2}(:\d\d)?\s*(am|pm|a\.m\.|p\.m\.)\s*(update)?\s*[-–—:]*\s*/i;
const TERRAIN =
  /\b(snow(fall|s|ing|pack)?\b|groom|cord|lift|trail|runs?\b|terrain|wind(?!ow)|powder|track|(re-?)?open(s|ed|ing)?\b(?! day)|clos(ed|es|ure)|delay|avalanche|control work|summit|upper mountain|visibility|ic[ey]\b|hold|coverage|chair|boundar)|\d″|\binch/i;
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
    .replace(/(\d)["”]/g, "$1″")
    .replace(/"([^"]*)"/g, "“$1”")
    .replace(/\.\.\./g, "…")
    .replace(/\s+/g, " ")
    .trim();
}

// Periods that don't end a sentence: abbreviations ("10 a.m.", "No. 5") and decimals ("3.5").
const ABBR =
  /\b(a\.m|p\.m|Mt|St|Dr|Jr|No|vs|approx|ft|Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec|Mon|Tue|Wed|Thu|Fri|Sat|Sun)\.|\d\.\d/gi;
// A one-dot leader stands in for their periods while the sentences are found.
const DOT = "․";

const sentences = (p: string) =>
  (p.replace(ABBR, (m) => m.replaceAll(".", DOT)).match(/[^.!?…]+(?:[.!?…]+["”’)]?|$)\s*/g) ?? [])
    .map((s) => s.trim().replaceAll(DOT, "."))
    .filter(Boolean);

/**
 * The written report's paragraphs, tidied, without their time stamps, each
 * marked if the staff set it aside by its label (an advisory, the amenities,
 * a reminder). A labeled section ("**Parking:**" alone) is left out whole, up
 * to the next heading of any kind.
 */
function parasOf(written: string): { text: string; aside: boolean }[] {
  const paras: { text: string; aside: boolean }[] = [];
  let section = false;
  for (const block of written.split(/\n/)) {
    const b = block.trim();
    if (!b) continue;
    // A heading ("**Parking:**") or a date line ("**Monday, January 4th 7:00 a.m.**").
    if (/^\*\*[^*]+\*\*:?$/.test(b)) {
      const label = tidy(b).replace(STAMP, "");
      section = label.endsWith(":") && ASIDE_LABEL.test(label);
      continue;
    }
    if (section) continue;
    const text = tidy(b).replace(STAMP, "");
    paras.push({ text, aside: ASIDE_LABEL.test(text) });
  }
  return paras;
}

/** The most leaves the report is turned through: the gist, not the whole. */
export const MAX_LEAVES = 5;

/**
 * The written report as leaves the page turns through, each a sentence or two
 * up to EXCERPT_MAX: every sentence about the snow and the terrain, in order,
 * from every paragraph not set aside; never selling, the lodge, an event, or
 * an instruction (the page shows the temperature already, and a greeting says
 * nothing).
 */
export function leavesOf(written: string, max = EXCERPT_MAX): string[] {
  const about = (s: string) =>
    TERRAIN.test(s.replace(/snow temp\w*/i, "")) && !ASIDE_SENTENCE.test(s);
  const keep = parasOf(written)
    .filter((p) => !p.aside)
    .flatMap((p) => sentences(p.text))
    .filter(about);
  const leaves: string[] = [];
  for (const s of keep) {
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

/** The report's first leaf. */
export const excerptOf = (written: string, max = EXCERPT_MAX): string | undefined =>
  leavesOf(written, max)[0];

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  deg: "°",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  eacute: "é",
  prime: "′",
  Prime: "″",
  times: "×",
};

const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

/** A report's HTML as plain paragraphs, its bold kept as "**" (the labels and headings). */
export function writtenOf(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(strong|b)\b[^>]*>/gi, "**")
    .replace(/<\/(p|li|h\d|div)>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z][a-z\d]*);/gi, (_, e: string) =>
      e[0] !== "#"
        ? (ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? "")
        : codePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))),
    )
    .replace(/[ \t ]+/g, " ")
    .replace(/\*\*[ ]*\*\*/g, " ");
}

type Posted = {
  date?: unknown;
  location?: { name?: unknown } | string | null;
  report?: unknown;
  amount?: unknown;
  base_depth?: unknown;
  unit_of_measurement?: unknown;
  author?: { name?: unknown } | null;
  computed?: Record<string, unknown> | null;
};

/** The resort tags the mountain's own reports "Primary" (not, say, its cross-country center's). */
const PRIMARY = /^primary$/i;

/**
 * The mountain's latest report, from the resort's list of them (JSON, each
 * tagged with where it's from). Undefined if it isn't one.
 */
export function parseReports(text: string, timeZone: string): SkiReport | undefined {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(list)) return undefined;
  const posts = (list as Posted[]).filter(
    (p) => p && typeof p === "object" && typeof p.date === "string",
  );
  const where = (p: Posted) =>
    typeof p.location === "string" ? p.location : String(p.location?.name ?? "");
  // Only the mountain's; any only where no report says where it's from at all.
  const placed = posts.some((p) => p.location != null);
  const ours = posts
    .filter((p) => !placed || PRIMARY.test(where(p)))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (placed && posts.length && !ours.length) console.warn("[ski] no report is the mountain's");
  const post = ours[0];
  const at = post && wallTime(String(post.date), timeZone);
  if (!post || !at) return undefined;
  const cm = /^c(m|entim)/i.test(String(post.unit_of_measurement ?? ""));
  const n = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.round(cm ? v / 2.54 : v) : undefined;
  // The staff's own measure of the new snow (the resort's computed day totals lag behind it).
  const new24 = n(post.amount);
  // Two days' snow: this report's and the day before's.
  const before = ours.find(
    (p) => String(p.date).slice(0, 10) === addDays(String(post.date).slice(0, 10), -1),
  );
  const prior = before ? n(before.amount) : undefined;
  const written = typeof post.report === "string" ? writtenOf(post.report) : "";
  const author = typeof post.author?.name === "string" ? post.author.name.trim() : "";
  return {
    at,
    author: author || undefined,
    new24,
    new48: new24 != null && prior != null ? new24 + prior : undefined,
    week: n(post.computed?.["7_day"]),
    base: n(post.base_depth),
    season: n(post.computed?.total),
    ...((leaves) => (leaves.length ? { excerpt: leaves[0], leaves } : {}))(leavesOf(written)),
    // Wherever the staff say it, an advisory too; only a real hold ("holding up well" isn't).
    hold: parasOf(written).some((p) => HOLD.test(p.text)) || undefined,
  };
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

/**
 * A lift's status in the resort's words, as the page draws it: running, held
 * (waiting on the wind, or delayed), or not. Closed is closed, whatever the
 * reason; opening later isn't open yet; anything else unknown is closed.
 */
export function statusOf(s: string): SkiLift["status"] {
  const w = s.toLowerCase().replace(/[_-]+/g, " ").trim();
  if (/\bclos/.test(w)) return "closed";
  if (/\b(hold|delay)/.test(w)) return "hold";
  if (/^open\b(?!ing)/.test(w) && !/\b(soon|at|later)\b/.test(w)) return "open";
  return "closed";
}

/**
 * The mountain's lifts, from the resort's list of them (JSON): the season's
 * only, in its order, and when it last changed one. Undefined if it isn't one.
 */
export function parseLifts(text: string): { lifts: SkiLift[]; at: string | null } | undefined {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!Array.isArray(list)) return undefined;
  const lifts: SkiLift[] = [];
  let at = 0;
  for (const l of list as Record<string, unknown>[]) {
    if (!l || typeof l.name !== "string" || typeof l.status !== "string") continue;
    // A summer lift (the bike park's) isn't the winter mountain's.
    if (typeof l.season === "string" && l.season.toLowerCase() !== "winter") continue;
    const carpet = l.type === "carpet" || undefined;
    lifts.push({ name: l.name.trim(), status: statusOf(l.status), ...(carpet ? { carpet } : {}) });
    if (typeof l.updated === "number" && l.updated > at) at = l.updated;
  }
  if (!lifts.length) return undefined;
  return { lifts, at: at ? new Date(at * 1000).toISOString() : null };
}

const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The wind at each lift's top, where a sensor shares the lift's name ("summit"
 * for Summit, "ridgeRunner" for Ridge Runner): the sensors that sit up top.
 */
export function liftWinds(
  lifts: SkiLift[],
  sensors: Record<string, SkiSensor>,
): Record<string, SkiSensor> {
  const out: Record<string, SkiSensor> = {};
  const named = Object.entries(sensors).map(([k, v]) => [bare(k), v] as const);
  for (const l of lifts) {
    const n = bare(l.name);
    const hit = named.find(([k]) => k.length >= 4 && (n === k || n.startsWith(k)));
    if (hit) out[l.name] = hit[1];
  }
  return out;
}

const Pt = z.tuple([z.number(), z.number()]);
const MapShape = z.object({
  view: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]),
  treeline: z.array(Pt).min(3),
  hatch: z.string().max(40_000).optional(),
  roads: z.array(z.array(Pt)).optional(),
  ridge: z.array(Pt).optional(),
  lodges: z.array(Pt).optional(),
  summit: Pt.optional(),
  lifts: z.record(z.string(), z.tuple([Pt, Pt])),
});

/** The mountain's drawing (SKI_MAP, JSON). Undefined if it isn't one. */
export function parseMap(text: string | undefined): SkiMap | undefined {
  if (!text) return undefined;
  try {
    const m = MapShape.safeParse(JSON.parse(text));
    return m.success ? m.data : undefined;
  } catch {
    return undefined;
  }
}

/** A lift's line on the mountain's drawing, by its name however it's spaced or cased. */
export function lineOf(map: SkiMap, name: string): SkiMap["lifts"][string] | undefined {
  if (map.lifts[name]) return map.lifts[name];
  const n = bare(name);
  return Object.entries(map.lifts).find(([k]) => bare(k) === n)?.[1];
}

/** Whether the lifts can be drawn: some of them, and the mountain to draw them on. */
export const hasLifts = (ski: Ski | null | undefined): boolean =>
  Boolean(ski?.map && ski.lifts?.some((l) => lineOf(ski.map!, l.name)));

/** A live stream's video id, from any of the ways its address is written (live, watch, short, embed). */
export function streamOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)\./, "");
    const id =
      host === "youtu.be"
        ? u.pathname.split("/")[1]
        : host === "youtube.com" || host === "youtube-nocookie.com"
          ? (u.searchParams.get("v") ?? u.pathname.match(/^\/(?:live|embed|shorts)\/([^/]+)/)?.[1])
          : null;
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** What the mountain's slide can show in the morning, in turn: its report, its lifts, its camera live, all its cameras' stills. */
export type MountainTurn = "report" | "lifts" | "cam" | "stills";

/**
 * Which turn a home slide is, and which round of turns (the report turns a
 * leaf each round): in the morning the mountain's visits take turns, the
 * report's, then the lifts', then the camera's, then the stills', each it
 * has; from noon, the
 * forecast's alone. Not a mountain slide: null.
 */
export function mountainTurn(
  slide: Slide | null | undefined,
  ski: Ski | null | undefined,
  now: Date,
  timeZone: string,
): { turn: MountainTurn; round: number } | null {
  if (slide?.kind !== "ski") return null;
  const visit = Math.floor(slide.n / SKI_EVERY);
  if (!weatherFirst(now.getTime(), timeZone)) return { turn: "report", round: visit };
  const turns: MountainTurn[] = [
    "report",
    ...(hasLifts(ski) ? (["lifts"] as const) : []),
    ...(ski?.cam ? (["cam"] as const) : []),
    ...(ski?.stills?.length ? (["stills"] as const) : []),
  ];
  return { turn: turns[visit % turns.length], round: Math.floor(visit / turns.length) };
}

/**
 * What a YouTube player's message says of its playing (its widget messages,
 * which it sends once asked to listen): true, it plays; false, it ended or
 * broke; null, nothing new.
 */
export function playingIn(data: unknown): boolean | null {
  let d = data;
  if (typeof d === "string") {
    try {
      d = JSON.parse(d);
    } catch {
      return null;
    }
  }
  if (!d || typeof d !== "object") return null;
  const { event, info } = d as { event?: unknown; info?: unknown };
  if (event === "onError") return false;
  const state =
    event === "onStateChange"
      ? info
      : (event === "infoDelivery" || event === "initialDelivery") &&
          info &&
          typeof info === "object"
        ? (info as { playerState?: unknown }).playerState
        : undefined;
  return state === 1 ? true : state === 0 ? false : null;
}
