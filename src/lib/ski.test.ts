import { describe, expect, it } from "vitest";
import {
  LEAF_MS,
  MAX_LEAVES,
  leafAt,
  excerptOf,
  leavesOf,
  inSeason,
  skiCue,
  inches,
  parseReport,
  parseSensors,
  reportToday,
  skiDays,
  skiLine,
  tidy,
  wallTime,
  windWords,
} from "./ski";
import type { Ski, SkiDay } from "./types";

const tz = "America/Los_Angeles";

// A made-up mountain's report, in the feed's shape (never the family's own).
const REPORT = `A made-up preamble.

Report title: Snow Report 2026-12-12 07:30:00
Published Date: 2026-12-12 07:30:00
Author: Sam

**Snow Report Measurements:**
Reported snow amount: 7
Overnight snow amount: 4
Base Depth: 48

**Totals:**
24 Hour Total: 7 inches
48 Hour Total: 12 inches
72 Hour Total: 12 inches
7 Day Total: 19 inches
Season Total: 88 inches

Written Report Information:
**Saturday, December 12th 7:30 a.m.**

Big news: season passes are on sale today at [our site](https://example.com/passes)!

Winter is back! A cold front left 7" of light snow overnight. It's 12*F at the base, topping out at 20*F. The snow temp is -8*C/18*F... wax up. Groomers laid corduroy on every blue off the main chairs, and the upper lifts open at 10 a.m. once patrol finishes.

The café has chili and hot cocoa.

**Parking Info:**

Lots fill by 9 a.m.; carpool if you can.`;

describe("parseReport", () => {
  const r = parseReport(REPORT, tz)!;

  it("reads the numbers and when it was written", () => {
    expect(r).toMatchObject({ author: "Sam", new24: 7, new48: 12, week: 19, base: 48, season: 88 });
    expect(r.at).toBe("2026-12-12T15:30:00.000Z");
  });

  it("keeps the terrain, never the shop, the temperature, or the back matter", () => {
    expect(r.excerpt).toBe(
      "A cold front left 7″ of light snow overnight. Groomers laid corduroy on every blue off the main chairs, and the upper lifts open at 10 a.m. once patrol finishes.",
    );
    expect(r.excerpt).not.toMatch(/pass|café|parking|°/i);
    expect(r.hold).toBeUndefined();
  });

  it("notices a hold, and only a real one", () => {
    const held = REPORT.replace("once patrol finishes", "but the summit is on wind hold");
    expect(parseReport(held, tz)?.hold).toBe(true);
    const holding = REPORT.replace("once patrol finishes", "and the snow is holding up well");
    expect(parseReport(holding, tz)?.hold).toBeUndefined();
    // Not in the back matter either.
    expect(parseReport(`${REPORT}\n\nThe tubing hill is on hold today.`, tz)?.hold).toBeUndefined();
  });

  it("reads a report with no written part: the numbers alone", () => {
    const bare = REPORT.split("Written Report Information:")[0];
    const r = parseReport(bare, tz);
    expect(r).toMatchObject({ base: 48, new24: 7 });
    expect(r?.excerpt).toBeUndefined();
    expect(r?.leaves).toBeUndefined();
  });

  it("isn't fooled by something else", () => {
    expect(parseReport("Service unavailable", tz)).toBeUndefined();
  });
});

describe("excerptOf", () => {
  it("keeps whole sentences within its budget, and cuts only a first one too long", () => {
    const long = `Snow ${"and more snow ".repeat(30)}fell.`;
    const out = excerptOf(`${long} The lifts open at nine.`, 120)!;
    expect(out.length).toBeLessThanOrEqual(120);
    expect(out.endsWith("…")).toBe(true);
    expect(excerptOf("Lifts open at nine. Snow is soft. Trails are groomed.", 40)).toBe(
      "Lifts open at nine. Snow is soft.",
    );
  });

  it("never breaks a sentence at a decimal or an abbreviation", () => {
    expect(
      excerptOf('We got 3.5" overnight. Groomers hit No. 5 and Mt. Pine runs at 7 a.m. sharp.'),
    ).toBe("We got 3.5″ overnight. Groomers hit No. 5 and Mt. Pine runs at 7 a.m. sharp.");
  });

  it("leaves out a greeting, keeping the first sentence only if nothing else is about the mountain", () => {
    expect(excerptOf("Good morning, everyone! Lifts open at nine.")).toBe("Lifts open at nine.");
    expect(excerptOf("Good morning! Lots of snow.")).toBe("Lots of snow.");
  });

  it("says nothing when no paragraph is about the mountain", () => {
    expect(excerptOf("Passes are on sale today!\n\nThe café is open.")).toBeUndefined();
  });
});

describe("tidy", () => {
  it("sets degrees, inches, quotes, and ellipses as the page does", () => {
    expect(tidy(`It's 15*F with 3" new and "dust on crust"... **nice**`)).toBe(
      "It's 15° with 3″ new and “dust on crust”… nice",
    );
    expect(tidy("Snow at -9*C/16*F, or 16*F/-9*C")).toBe("Snow at 16°, or 16°");
  });
});

describe("parseSensors and windWords", () => {
  const table = `| Sensor Name | Temperature (°F) | Wind Direction | Low Wind Speed (mph) | High Wind Speed (mph) |
|---|---|---|---|---|
| lodge | 21.3 | N | 0 | 0 |
| top | 16.6 | WSW | 11.2 | 17.7 |
| ridge | 18 | NE | -0.2 | 1.4 |`;
  const s = parseSensors(table);

  it("reads every sensor by name, rounded", () => {
    expect(s.top).toEqual({ temp: 17, dir: "WSW", lo: 11, hi: 18 });
    expect(s.ridge.lo).toBe(0);
  });

  it("says the wind as a person would", () => {
    expect(windWords(s.lodge)).toBe("calm");
    expect(windWords(s.top)).toBe("west-southwest wind 11 to 18 mph");
    expect(windWords({ temp: 0, dir: "S", lo: 20, hi: 21 })).toBe("south wind 21 mph");
  });
});

describe("skiDays", () => {
  // Two days of hours, 4 p.m. the evening before day one through day two.
  const hours = Array.from({ length: 72 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 11, i));
    return d.toISOString().slice(0, 13) + ":00";
  });
  const at = (t: string) => hours.indexOf(t);
  const snowfall = hours.map(() => 0);
  const precipitation = hours.map(() => 0);
  const level = hours.map(() => 4000);
  // Tonight's snow (8 p.m. on the 11th) counts toward the 12th; 5 p.m. on the 12th toward the 13th.
  snowfall[at("2026-12-11T20:00")] = 3;
  snowfall[at("2026-12-12T10:00")] = 1.5;
  snowfall[at("2026-12-12T17:00")] = 2;
  // Rain on the 13th, the freezing level mid-mountain.
  precipitation[at("2026-12-13T09:00")] = 0.2;
  level[at("2026-12-13T09:00")] = 7230;
  const days = skiDays(
    { time: hours, snowfall, precipitation, freezing_level_height: level },
    {
      time: ["2026-12-11", "2026-12-12", "2026-12-13"],
      weather_code: [3, 73, 61],
      temperature_2m_max: [30, 25.4, 34],
      wind_gusts_10m_max: [20, 30, 50],
    },
    { base: 6000, summit: 9000 },
  );

  it("counts each day's snow from 4 p.m. the day before, and skips a day half there", () => {
    expect(days.map((d) => d.date)).toEqual(["2026-12-12", "2026-12-13"]);
    expect(days[0]).toMatchObject({ snow: 4.5, high: 25, code: 73, gust: 30 });
    expect(days[0].rain).toBeUndefined();
    expect(days[1].snow).toBe(2);
  });

  it("marks rain below the freezing level, to the nearest 500 feet", () => {
    expect(days[1].rain).toBe(7000);
  });
});

const day = (date: string, snow: number, extra: Partial<SkiDay> = {}): SkiDay => ({
  date,
  snow,
  high: 28,
  code: 3,
  gust: 20,
  ...extra,
});
const today = "2026-12-12";
const week = (snows: number[], extra: Partial<SkiDay>[] = []) =>
  snows.map((s, i) => day(`2026-12-${13 + i}`, s, extra[i]));

describe("skiLine", () => {
  it("calls a big storm, a powder day, rain to the summit, a few inches, wind, or none", () => {
    expect(skiLine(week([10, 9, 6, 0, 0]), today)).toBe(
      "A big storm: about 25 inches by Tuesday, the most tomorrow.",
    );
    expect(skiLine(week([1, 8, 3, 0, 0]), today)).toBe(
      "Powder Monday: about 8 inches by morning, more Tuesday.",
    );
    expect(skiLine([day(today, 7), ...week([0, 0])], today)).toBe("Powder today: about 7 inches.");
    expect(skiLine(week([0, 2, 0, 0, 0], [{}, {}, { rain: "all" }]), today)).toBe(
      "Rain to the summit Tuesday; about 2 inches of snow in all.",
    );
    expect(skiLine(week([1, 0, 2, 0, 0]), today)).toBe(
      "A few inches tomorrow and Tuesday: about 3 in all.",
    );
    expect(skiLine(week([2, 3, 4, 0, 0]), today)).toBe(
      "Snow tomorrow, Monday, and Tuesday: about 9 inches in all.",
    );
    expect(skiLine(week([0, 0, 0, 0, 0], [{}, { gust: 50 }]), today)).toBe(
      "Dry, with strong wind up top Monday: upper lifts may wait.",
    );
    expect(skiLine(week([0, 0.3, 0, 0, 0]), today)).toBe("No new snow through Thursday.");
    expect(skiLine(week([0, 0, 0], [{ high: 20 }, { high: 18 }, { high: 22 }]), today)).toBe(
      "No new snow through Tuesday, and cold.",
    );
  });
});

describe("the page's small words", () => {
  it("writes inches: none, under one, or whole", () => {
    expect([inches(0), inches(0.05), inches(0.4), inches(6.6)]).toEqual(["", "", "<1″", "7″"]);
  });

  it("finds a wall time's instant across the clocks changing", () => {
    expect(wallTime("2026-07-01 08:00:00", tz)).toBe("2026-07-01T15:00:00.000Z");
    expect(wallTime("2026-01-01 08:00:00", tz)).toBe("2026-01-01T16:00:00.000Z");
    expect(wallTime("nope", tz)).toBeUndefined();
  });

  it("is in season while the mountain reports with snow down, and knows the morning's report", () => {
    const now = new Date("2026-12-12T17:00:00Z");
    const ski = (at: string, base = 40): Ski => ({
      name: "Mount Example",
      report: { at, base },
      summit: null,
      base: null,
      code: null,
      isDay: true,
      days: null,
    });
    expect(inSeason(ski("2026-12-12T15:30:00Z"), now)).toBe(true);
    expect(inSeason(ski("2026-12-09T15:30:00Z"), now)).toBe(false);
    expect(inSeason(null, now)).toBe(false);
    // A preseason note, no snow on the ground: not yet.
    expect(inSeason(ski("2026-12-12T15:30:00Z", 0), now)).toBe(false);
    expect(reportToday({ at: "2026-12-12T15:30:00Z" }, "2026-12-12", tz)).toBe(true);
    expect(reportToday({ at: "2026-12-12T06:00:00Z" }, "2026-12-12", tz)).toBe(false);
  });
});

describe("skiCue", () => {
  const ski = (days: SkiDay[] | null): Ski => ({
    name: "Mount Example",
    report: { at: "2026-12-12T15:30:00Z", base: 40 },
    summit: null,
    base: null,
    code: null,
    isDay: true,
    days,
  });
  it("gives the morning the report alone; the afternoon needs a forecast", () => {
    const morning = new Date("2026-12-12T17:00:00Z"); // 9 a.m.
    const afternoon = new Date("2026-12-12T22:00:00Z"); // 2 p.m.
    expect(skiCue(ski(null), morning, tz)).toBe(true);
    expect(skiCue(ski(null), afternoon, tz)).toBe(false);
    expect(skiCue(ski([day("2026-12-13", 2)]), afternoon, tz)).toBe(true);
  });
});

describe("leavesOf", () => {
  const written = [
    "**Monday, January 4th 7:00 a.m.**",
    "Good morning! Six inches fell overnight. Groomers worked every blue run.",
    "Season passes are on sale at the lodge.",
    "The upper lifts open at 10 a.m. once patrol finishes. Watch for thin coverage on the ridge. Grab a coffee.",
    "**Parking:**",
    "Lots fill early.",
  ].join("\n\n");

  it("turns through every sentence about the mountain, in order, a sentence or two a leaf", () => {
    const leaves = leavesOf(written, 80);
    expect(leaves).toEqual([
      "Six inches fell overnight. Groomers worked every blue run.",
      "The upper lifts open at 10 a.m. once patrol finishes.",
      "Watch for thin coverage on the ridge.",
    ]);
    for (const l of leaves) expect(l.length).toBeLessThanOrEqual(80);
    expect(leavesOf(written)[0]).toBe(excerptOf(written));
  });

  it("stops at a handful of leaves: the first, in order", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Run ${i} is groomed and open today.`).join(
      " ",
    );
    const leaves = leavesOf(long, 40);
    expect(leaves).toHaveLength(MAX_LEAVES);
    expect(leaves[0]).toBe("Run 0 is groomed and open today.");
    expect(leaves.at(-1)).toBe(`Run ${MAX_LEAVES - 1} is groomed and open today.`);
  });

  it("cuts a sentence too long for a leaf at a word", () => {
    const leaves = leavesOf(`Groomers ${"worked hard all night on ".repeat(6)}every run.`, 60);
    expect(leaves).toHaveLength(1);
    expect(leaves[0].length).toBeLessThanOrEqual(60);
    expect(leaves[0].endsWith("…")).toBe(true);
  });

  it("leaves out a whole paragraph that sells, snow and all", () => {
    expect(
      leavesOf("Fresh snow on every run. Season passes are on sale today.\n\nLifts open at nine."),
    ).toEqual(["Lifts open at nine."]);
  });

  it("falls back to the first sentence when only the snow's temperature is named", () => {
    expect(leavesOf("The snow temperature is cold. Bring wax.")).toEqual([
      "The snow temperature is cold.",
    ]);
  });

  it("gives the report's first leaf as its excerpt", () => {
    const r = parseReport(REPORT, tz)!;
    expect(r.leaves?.[0]).toBe(r.excerpt);
  });
});

describe("leafAt", () => {
  it("holds one leaf for a whole home visit, the next each visit", () => {
    // However the 30-second slide falls on the clock, the visit decides.
    for (const now of [0, 19_000, 25_000, 45_000, 49_000])
      expect(leafAt(4, { visit: 7, since: 0, now })).toBe(3);
    expect(leafAt(4, { visit: 8, since: 0, now: 0 })).toBe(0);
  });

  it("turns every half minute from the asking, opening on the first, and round again", () => {
    const since = 1_000_017;
    expect(leafAt(3, { since, now: since })).toBe(0);
    expect(leafAt(3, { since, now: since + LEAF_MS - 1 })).toBe(0);
    expect(leafAt(3, { since, now: since + LEAF_MS })).toBe(1);
    expect(leafAt(3, { since, now: since + 3 * LEAF_MS })).toBe(0);
    expect(leafAt(0, { since, now: since })).toBe(0);
  });
});
