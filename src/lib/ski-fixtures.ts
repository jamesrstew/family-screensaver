import { addDays, dayKey } from "./time";
import type { Ski, SkiDay } from "./types";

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
