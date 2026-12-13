import { addDays, dayKey } from "./time";
import type { Ski, SkiDay, SkiLift, SkiMap } from "./types";

/*
 * A made-up mountain for design review (?page=ski&ski=…, or on home): never
 * the family's own (DOCTRINE §17).
 */
export const FAKE_SKIS = ["fresh", "storm", "quiet", "early", "wind"] as const;
export type FakeSki = (typeof FAKE_SKIS)[number];

const EXCERPT =
  "Winter is back on the hill! A cold front left 9″ of light, dry snow overnight, and the groomers have been busy: corduroy on every green and blue off the main chairs.";

const LEAVES = [
  EXCERPT,
  "The upper mountain opens at 10 a.m. once patrol finishes avalanche work; expect a line at the summit chair.",
  "Watch for thin coverage on the ridge and early-season obstacles off the groomed runs.",
];

/** A made-up cone and its lifts, in the map's units (a 1600 x 900 sheet). */
const MAP: SkiMap = {
  view: [0, 0, 1600, 900],
  summit: [800, 150],
  treeline: [
    [800, 140],
    [930, 190],
    [1040, 300],
    [1080, 420],
    [1000, 470],
    [870, 450],
    [760, 470],
    [640, 440],
    [560, 400],
    [600, 290],
    [690, 190],
  ],
  roads: [
    [
      [200, 330],
      [360, 200],
      [560, 120],
      [800, 90],
      [1040, 120],
      [1240, 200],
      [1400, 330],
    ],
  ],
  ridge: [
    [800, 150],
    [840, 250],
    [880, 340],
    [900, 450],
  ],
  lodges: [
    [760, 820],
    [420, 700],
    [1130, 760],
  ],
  lifts: {
    "Summit Chair": [
      [760, 520],
      [790, 165],
    ],
    "Ridge Express": [
      [760, 820],
      [900, 470],
    ],
    "Long Way": [
      [1130, 760],
      [1080, 420],
    ],
    "Far Side": [
      [1450, 700],
      [1060, 330],
    ],
    "East Bowl": [
      [260, 620],
      [600, 330],
    ],
    "Bunny Hill": [
      [420, 700],
      [480, 610],
    ],
  },
};

const LIFTS: SkiLift[] = [
  { name: "Summit Chair", status: "closed" },
  { name: "Ridge Express", status: "open" },
  { name: "Long Way", status: "open" },
  { name: "Far Side", status: "closed" },
  { name: "East Bowl", status: "open" },
  { name: "Bunny Hill", status: "open" },
];

export function fakeSki(kind: FakeSki, now: Date, timeZone: string): Ski {
  const today = dayKey(now, timeZone);
  const at = new Date(now.getTime() - 3 * 3_600_000).toISOString();
  const day = (i: number, snow: number, extra: Partial<SkiDay> = {}): SkiDay => ({
    date: addDays(today, i),
    snow,
    high: 24 + ((i * 5) % 9),
    code: snow >= 1 ? 73 : i % 2 ? 2 : 0,
    gust: 18 + i * 3,
    ...extra,
  });
  const base: Ski = {
    name: "Mount Example",
    report: {
      at,
      author: "Sam",
      new24: 9,
      new48: 11,
      week: 20,
      base: 62,
      season: 141,
      excerpt: EXCERPT,
      leaves: LEAVES,
    },
    summit: { temp: 14, dir: "WNW", lo: 12, hi: 21 },
    base: { temp: 19, dir: "W", lo: 0, hi: 2 },
    code: 3,
    isDay: true,
    days: [day(0, 9), day(1, 0.4), day(2, 0), day(3, 3), day(4, 7), day(5, 2)],
    lifts: LIFTS,
    liftsAt: new Date(now.getTime() - 20 * 60_000).toISOString(),
    winds: {
      "Summit Chair": { temp: 14, dir: "WNW", lo: 12, hi: 21 },
      "Far Side": { temp: 15, dir: "W", lo: 10, hi: 17 },
    },
    map: MAP,
  };
  if (kind === "fresh") return base;
  if (kind === "storm")
    return {
      ...base,
      report: { ...base.report!, new24: 18, new48: 31, week: 44, excerpt: base.report!.excerpt },
      days: [day(0, 18), day(1, 14), day(2, 11, { rain: 6500 }), day(3, 2), day(4, 0), day(5, 0)],
    };
  if (kind === "quiet")
    return {
      ...base,
      report: {
        ...base.report!,
        new24: 0,
        new48: 0,
        week: 0,
        excerpt: "Clear skies and firm, fast groomers this morning. Spring is in the air.",
        leaves: undefined,
      },
      days: [day(0, 0), day(1, 0), day(2, 0), day(3, 0), day(4, 0), day(5, 0)],
    };
  if (kind === "early")
    // No report yet this morning: yesterday's.
    return {
      ...base,
      report: { ...base.report!, at: new Date(now.getTime() - 26 * 3_600_000).toISOString() },
    };
  return {
    ...base,
    report: {
      ...base.report!,
      hold: true,
      excerpt:
        "Strong winds up top this morning: the summit chair is on wind hold, and lower lifts are spinning. Groomed runs are firm.",
      leaves: undefined,
    },
    summit: { temp: 9, dir: "SW", lo: 38, hi: 52 },
    lifts: LIFTS.map((l) => (l.name === "Summit Chair" ? { ...l, status: "hold" as const } : l)),
    winds: {
      "Summit Chair": { temp: 9, dir: "SW", lo: 38, hi: 52 },
      "Far Side": { temp: 11, dir: "SW", lo: 30, hi: 47 },
    },
    days: [
      day(0, 1),
      day(1, 0, { gust: 55 }),
      day(2, 0),
      day(3, 0, { rain: "all" }),
      day(4, 4),
      day(5, 0),
    ],
  };
}
