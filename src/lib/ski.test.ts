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
  parseReports,
  parseLifts,
  liftWinds,
  parseMap,
  hasLifts,
  lineOf,
  mountainTurn,
  playingIn,
  streamOf,
  statusOf,
  writtenOf,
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

// A made-up mountain's reports, in the resort list's shape (never the family's own, nor its words).
const WRITTEN = [
  "<p><strong>Saturday, December 12th&nbsp;7:30 a.m.&nbsp;</strong></p>",
  '<p><strong>6:45am Morning Note:</strong> Winter is back! A cold front left 7&quot; of light snow overnight. It&rsquo;s 12*F at the base. Groomers laid corduroy on every blue off the main chairs, and the upper lifts open at 10 a.m. once patrol finishes. Stay out of roped areas, please, and do not enter closed terrain. See the lift page <a href="https://example.com/lifts">found here</a>.</p>',
  '<p>Day passes are on sale today, and <strong>fresh snow</strong> is on every run. Buy yours <a href="https://example.com/passes">online</a>.</p>',
  "<p><strong>Heads Up:</strong> Conditions are early season. Expect thin coverage on the ridge.</p>",
  "<p><strong>Lodge Hours:</strong> The caf&eacute; has chili, and the lodge is open.</p>",
  "<p><strong>Parking Info:</strong></p><p>Lots fill by 9 a.m.; the overflow lot opens at 8.</p>",
].join("");
const post = (over: Record<string, unknown> = {}) => ({
  date: "2026-12-12 07:00:00",
  location: { name: "Primary" },
  report: WRITTEN,
  amount: 7,
  base_depth: 48,
  unit_of_measurement: "in",
  author: { name: "Sam" },
  computed: { "24_hour": 0, "48_hour": 3, "7_day": 19, total: 88 },
  ...over,
});
// Out of order, the mountain's oldest first, with another place's newer report among them.
const REPORTS = JSON.stringify([
  post({ date: "2026-12-11 07:00:00", amount: 5, report: "<p>Snow!</p>" }),
  post({ date: "2026-12-12 08:00:00", location: { name: "Other" }, amount: 1, base_depth: 20 }),
  post(),
]);
const reportOf = (written: string) => JSON.stringify([post({ report: written })]);
const leavesIn = (html: string) => parseReports(reportOf(html), tz)?.leaves;

describe("parseReports", () => {
  const r = parseReports(REPORTS, tz)!;

  it("reads the mountain's latest report, never another place's, and when it was written", () => {
    expect(r).toMatchObject({ author: "Sam", new24: 7, week: 19, base: 48, season: 88 });
    expect(r.at).toBe("2026-12-12T15:00:00.000Z");
  });

  it("adds the day before's snow for two days', and only the day before's", () => {
    expect(r.new48).toBe(12);
    expect(parseReports(JSON.stringify([post()]), tz)?.new48).toBeUndefined();
    const older = post({ date: "2026-12-10 07:00:00", amount: 5 });
    expect(parseReports(JSON.stringify([older, post()]), tz)?.new48).toBeUndefined();
  });

  it("keeps the snow and the terrain: never the shop, an aside, an instruction, or the back matter", () => {
    expect(r.leaves).toEqual([
      "A cold front left 7″ of light snow overnight. Groomers laid corduroy on every blue off the main chairs, and the upper lifts open at 10 a.m. once patrol finishes.",
    ]);
    expect(r.excerpt).toBe(r.leaves?.[0]);
    expect(r.leaves?.join(" ")).not.toMatch(/pass|café|parking|°|closed|lift page|thin|note/i);
    expect(r.hold).toBeUndefined();
  });

  it("keeps the mountain's status: closed, delayed, reopening", () => {
    expect(
      leavesIn(
        "<p>The summit is closed today.</p><p>Avalanche control is delaying the upper mountain.</p><p>The north side reopens at 11.</p>",
      ),
    ).toEqual([
      "The summit is closed today. Avalanche control is delaying the upper mountain. The north side reopens at 11.",
    ]);
    expect(leavesIn("<p>Snow showers will pass by noon. Powder day is here!</p>")).toEqual([
      "Snow showers will pass by noon. Powder day is here!",
    ]);
  });

  it("notices a hold, an aside's too, and only a real one", () => {
    const held = WRITTEN.replace("once patrol finishes", "but the summit is on wind hold");
    expect(parseReports(reportOf(held), tz)?.hold).toBe(true);
    const advised = WRITTEN.replace("Expect thin coverage", "The ridge chair is on wind hold");
    expect(parseReports(reportOf(advised), tz)?.hold).toBe(true);
    const holding = WRITTEN.replace("once patrol finishes", "and the snow is holding up well");
    expect(parseReports(reportOf(holding), tz)?.hold).toBeUndefined();
    // Not in the back matter.
    const lot = WRITTEN.replace("the overflow lot opens at 8", "the tubing hill is on hold");
    expect(parseReports(reportOf(lot), tz)?.hold).toBeUndefined();
  });

  it("reads a report with no written part: the numbers alone", () => {
    const r = parseReports(reportOf(""), tz);
    expect(r).toMatchObject({ base: 48, new24: 7 });
    expect(r?.excerpt).toBeUndefined();
    expect(r?.leaves).toBeUndefined();
  });

  it("takes any report only where none says where it's from; centimeters as inches", () => {
    const bare = JSON.stringify([
      post({ location: null, base_depth: 127, unit_of_measurement: "CM" }),
    ]);
    expect(parseReports(bare, tz)?.base).toBe(50);
    // A place given as a plain word still counts.
    const words = JSON.stringify([
      post({ location: "Other", date: "2026-12-12 08:00:00", base_depth: 1 }),
      post({ location: "Primary" }),
    ]);
    expect(parseReports(words, tz)?.base).toBe(48);
  });

  it("isn't fooled by something else", () => {
    expect(parseReports("Service unavailable", tz)).toBeUndefined();
    expect(parseReports("{}", tz)).toBeUndefined();
    expect(
      parseReports(JSON.stringify([post({ location: { name: "Other" } })]), tz),
    ).toBeUndefined();
  });
});

describe("writtenOf", () => {
  it("sets the HTML as paragraphs, keeping its bold and every space", () => {
    expect(
      writtenOf("<p><strong>Up:</strong> We spin <b>A,&nbsp;B</b> &amp; C.<br>Then D.</p><p>E</p>"),
    ).toBe("**Up:** We spin **A, B** & C.\nThen D.\n\nE\n\n");
  });

  it("reads entities, and leaves out any it can't", () => {
    expect(writtenOf("1&frac12;&quot; &#8220;caf&eacute;&#x201D; &bogus;&#99999999;")).toBe(
      '1½" “café” ',
    );
  });
});

describe("the written report's sections", () => {
  it("ends an aside section at the next heading, of any kind", () => {
    expect(
      leavesOf(
        "Six inches fell.\n\n**Parking:**\n\nLots fill.\n\n**Sunday, Dec. 13 7:00 a.m.**\n\nGroomers hit every run.",
      ),
    ).toEqual(["Six inches fell. Groomers hit every run."]);
  });

  it("sets aside a labeled paragraph whatever the label's first word, and after a line break", () => {
    expect(
      leavesOf(
        "Lifts open at nine.\n**Today's Events:** The snow sculptures are on the lift plaza.",
      ),
    ).toEqual(["Lifts open at nine."]);
  });

  it("never breaks a sentence at a month", () => {
    expect(leavesOf("Opening Dec. 12 with six lifts spinning.")).toEqual([
      "Opening Dec. 12 with six lifts spinning.",
    ]);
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

  it("leaves out a greeting", () => {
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

  it("leaves out a sentence that sells, never the snow beside it", () => {
    expect(
      leavesOf("Fresh snow on every run. Season passes are on sale today.\n\nLifts open at nine."),
    ).toEqual(["Fresh snow on every run. Lifts open at nine."]);
  });

  it("leaves out what the staff set aside, by its label", () => {
    expect(
      leavesOf("Lifts open at nine.\n\n**Reminder:** Passholders ski first, and the snow is deep."),
    ).toEqual(["Lifts open at nine."]);
  });

  it("says nothing when only the snow's temperature or an opening day is named", () => {
    expect(leavesOf("The snow temperature is cold. Bring wax.")).toEqual([]);
    expect(leavesOf("Happy Opening Day!")).toEqual([]);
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

describe("parseLifts", () => {
  const list = [
    { name: "Main Chair", status: "open", season: "winter", type: "quad", updated: 1797181396 },
    { name: "Top Chair", status: "Wind Hold", season: "winter", type: "quad", updated: 1797100000 },
    { name: "Back Chair", status: "closed", season: "winter", type: "triple" },
    { name: "Little Carpet", status: "open", season: "winter", type: "carpet" },
    { name: "Main Chair (Summer)", status: "closed", season: "summer", type: "quad" },
  ];

  it("reads the season's lifts, their status, and when one last changed", () => {
    const r = parseLifts(JSON.stringify(list))!;
    expect(r.lifts).toEqual([
      { name: "Main Chair", status: "open" },
      { name: "Top Chair", status: "hold" },
      { name: "Back Chair", status: "closed" },
      { name: "Little Carpet", status: "open", carpet: true },
    ]);
    expect(r.at).toBe(new Date(1797181396 * 1000).toISOString());
  });

  it("isn't fooled by something else", () => {
    expect(parseLifts("nope")).toBeUndefined();
    expect(parseLifts("[]")).toBeUndefined();
    expect(parseLifts(JSON.stringify([{ name: 3 }]))).toBeUndefined();
  });
});

describe("liftWinds", () => {
  it("gives a lift the wind of the sensor that shares its name", () => {
    const s = { temp: 20, dir: "SW", lo: 20, hi: 39 };
    const w = liftWinds(
      [
        { name: "Cloud Runner", status: "closed" },
        { name: "Ridge Express", status: "open" },
        { name: "Bottom", status: "open" },
      ],
      // Too short a name to trust ("bot") gives no one its wind.
      { cloudRunner: s, ridge: { ...s, hi: 20 }, lodge: s, bot: s },
    );
    expect(w).toEqual({ "Cloud Runner": s, "Ridge Express": { ...s, hi: 20 } });
  });
});

describe("parseMap and hasLifts", () => {
  const map = {
    view: [0, 0, 100, 100],
    treeline: [
      [1, 1],
      [2, 2],
      [3, 1],
    ],
    lifts: {
      A: [
        [0, 0],
        [1, 1],
      ],
    },
  };

  it("reads the mountain's drawing, and nothing that isn't one", () => {
    expect(parseMap(JSON.stringify(map))?.lifts.A).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(parseMap(undefined)).toBeUndefined();
    expect(parseMap("{")).toBeUndefined();
    expect(parseMap(JSON.stringify({ ...map, view: [0, 0, 0, 1] }))).toBeUndefined();
  });

  it("draws the lifts only with the drawing and a lift on it", () => {
    const ski = {
      map: parseMap(JSON.stringify(map))!,
      lifts: [{ name: "A", status: "open" as const }],
    };
    expect(hasLifts(ski as never)).toBe(true);
    expect(hasLifts({ ...ski, lifts: [{ name: "B", status: "open" as const }] } as never)).toBe(
      false,
    );
    expect(hasLifts({ ...ski, map: null } as never)).toBe(false);
  });
});

describe("statusOf", () => {
  it("reads the resort's words: closed is closed, opening later isn't open, and the unknown is closed", () => {
    const cases: [string, string][] = [
      ["open", "open"],
      ["Open", "open"],
      ["OPEN", "open"],
      ["closed", "closed"],
      ["Closed – wind", "closed"],
      ["Closed due to wind", "closed"],
      ["wind_hold", "hold"],
      ["On Hold", "hold"],
      ["Delayed", "hold"],
      ["Opening at 10", "closed"],
      ["Opening soon", "closed"],
      ["Open soon", "closed"],
      ["scheduled", "closed"],
      ["", "closed"],
    ];
    for (const [words, status] of cases) expect([words, statusOf(words)]).toEqual([words, status]);
  });
});

describe("lineOf and mountainTurn", () => {
  const map = {
    view: [0, 0, 100, 100] as [number, number, number, number],
    treeline: [] as [number, number][],
    lifts: {
      "Big Chair": [
        [0, 0],
        [1, 1],
      ] as [[number, number], [number, number]],
    },
  };

  it("finds a lift on the drawing however its name is spaced or cased", () => {
    expect(lineOf(map, "big  chair")).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(lineOf(map, "Small Chair")).toBeUndefined();
  });

  it("takes turns in the morning: report, lifts, camera, each the mountain has", () => {
    const ski = { map, lifts: [{ name: "Big Chair", status: "open" as const }] };
    const morning = new Date("2026-12-12T17:00:00Z"); // 9 a.m. Pacific
    const afternoon = new Date("2026-12-12T22:00:00Z"); // 2 p.m.
    const turns = (s: object, at = morning) =>
      [2, 6, 10, 14, 18, 22, 26].map((n) => mountainTurn({ kind: "ski", n }, s as never, at, tz));
    const cam = { ...ski, cam: "abcDEF_12-x" };
    expect(turns(cam).map((t) => t?.turn)).toEqual([
      "report",
      "lifts",
      "cam",
      "report",
      "lifts",
      "cam",
      "report",
    ]);
    // The report turns a leaf each round, so no leaf is skipped.
    expect(turns(cam).map((t) => t?.round)).toEqual([0, 0, 0, 1, 1, 1, 2]);
    // No lifts to draw: the report and the camera alone.
    expect(turns({ ...cam, map: null }).map((t) => t?.turn)).toEqual([
      "report",
      "cam",
      "report",
      "cam",
      "report",
      "cam",
      "report",
    ]);
    // Neither: the report, a leaf a visit.
    expect(turns({ name: "x" }).map((t) => t?.round)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // From noon, the forecast's alone; and not a mountain slide, nothing.
    expect(new Set(turns(cam, afternoon).map((t) => t?.turn))).toEqual(new Set(["report"]));
    expect(mountainTurn({ kind: "weather", n: 6 } as never, cam as never, morning, tz)).toBeNull();
    expect(mountainTurn(null, cam as never, morning, tz)).toBeNull();
    // With the cameras' stills too: a fourth turn, after the live one.
    const all = { ...cam, stills: ["https://example.com/a.jpg"] };
    expect(turns(all).map((t) => t?.turn)).toEqual([
      "report",
      "lifts",
      "cam",
      "stills",
      "report",
      "lifts",
      "cam",
    ]);
    expect(turns({ ...all, stills: [] }).map((t) => t?.turn)[3]).toBe("report");
    expect(turns(all).map((t) => t?.round)).toEqual([0, 0, 0, 0, 1, 1, 1]);
    // Stills but no lifts to draw: the report, the camera, the stills.
    expect(turns({ ...all, map: null }).map((t) => t?.turn)).toEqual([
      "report",
      "cam",
      "stills",
      "report",
      "cam",
      "stills",
      "report",
    ]);
  });

  it("hears from a player whether it's playing, whichever message says so", () => {
    expect(playingIn(JSON.stringify({ event: "initialDelivery", info: { playerState: 1 } }))).toBe(
      true,
    );
    expect(playingIn(JSON.stringify({ event: "infoDelivery", info: { playerState: 1 } }))).toBe(
      true,
    );
    expect(playingIn({ event: "onStateChange", info: 1 })).toBe(true);
    // Ended, or broken: the report has the turn back.
    expect(playingIn(JSON.stringify({ event: "onStateChange", info: 0 }))).toBe(false);
    expect(playingIn(JSON.stringify({ event: "onError", info: 150 }))).toBe(false);
    // Unstarted, buffering, other news, or nothing readable: nothing new.
    for (const m of [
      JSON.stringify({ event: "initialDelivery", info: { playerState: -1 } }),
      JSON.stringify({ event: "infoDelivery", info: { playerState: 3 } }),
      JSON.stringify({ event: "infoDelivery", info: { currentTime: 4 } }),
      JSON.stringify({ event: "onReady" }),
      "not json",
      null,
      42,
    ])
      expect(playingIn(m)).toBeNull();
  });

  it("reads a live stream's id from any way its address is written", () => {
    const id = "abcDEF_12-x";
    for (const url of [
      `https://www.youtube.com/live/${id}?si=share`,
      `https://www.youtube.com/watch?v=${id}`,
      `https://m.youtube.com/watch?v=${id}&t=3`,
      `https://youtu.be/${id}`,
      `https://youtu.be/${id}/?si=share`,
      `https://www.youtube-nocookie.com/embed/${id}`,
    ])
      expect(streamOf(url)).toBe(id);
    for (const url of [
      undefined,
      "",
      "not a url",
      "https://example.com/live/abcdefg",
      'https://www.youtube.com/live/a"b',
    ])
      expect(streamOf(url)).toBeNull();
  });
});
