import { describe, expect, it } from "vitest";
import { civilTwilight, declination, keptSun, sunTimes } from "./sun";
import { moodOf } from "./time";

describe("declination", () => {
  it("follows the seasons", () => {
    expect(declination(new Date("2026-06-21T12:00:00Z"))).toBeCloseTo(23.4, 0);
    expect(declination(new Date("2026-12-21T12:00:00Z"))).toBeCloseTo(-23.4, 0);
    expect(Math.abs(declination(new Date("2026-03-20T12:00:00Z")))).toBeLessThan(1.5);
  });
});

describe("civilTwilight", () => {
  it("is short at the equator and longer toward the poles", () => {
    const equinox = new Date("2026-03-20T12:00:00Z");
    expect(civilTwilight(0, equinox)).toBeGreaterThanOrEqual(20);
    expect(civilTwilight(0, equinox)).toBeLessThanOrEqual(23);
    // The published figures: about 27 minutes at 35 degrees, 32 at 45.
    expect(civilTwilight(35, equinox)).toBeGreaterThanOrEqual(25);
    expect(civilTwilight(35, equinox)).toBeLessThanOrEqual(28);
    expect(civilTwilight(45, equinox)).toBeGreaterThanOrEqual(29);
    expect(civilTwilight(45, equinox)).toBeLessThanOrEqual(32);
  });

  it("lengthens in summer and winter at mid-latitudes", () => {
    const at = (iso: string) => civilTwilight(42, new Date(iso));
    expect(at("2026-06-21T12:00:00Z")).toBeGreaterThan(at("2026-03-20T12:00:00Z"));
    expect(at("2026-12-21T12:00:00Z")).toBeGreaterThan(at("2026-03-20T12:00:00Z"));
  });

  it("holds the white nights to an hour and a half", () => {
    expect(civilTwilight(65, new Date("2026-06-21T12:00:00Z"))).toBe(90);
    expect(civilTwilight(-65, new Date("2026-12-21T12:00:00Z"))).toBe(90);
  });
});

describe("sunrise and sunset by astronomy", () => {
  const minutes = (iso: string) => {
    const d = new Date(iso);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
  };

  it("matches the almanac within a few minutes", () => {
    // Greenwich, Dec. 16, 2026: sunrise about 8:03 a.m., sunset about 3:52 p.m. (UTC).
    const g = sunTimes(51.48, 0, new Date("2026-12-16T12:00:00Z"))!;
    expect(Math.abs(minutes(g.sunrise) - (8 * 60 + 3))).toBeLessThanOrEqual(5);
    expect(Math.abs(minutes(g.sunset) - (15 * 60 + 52))).toBeLessThanOrEqual(5);
    // New York, June 21, 2026: about 5:25 a.m. and 8:31 p.m. EDT (9:25 and 0:31 UTC).
    const ny = sunTimes(40.71, -74.01, new Date("2026-06-21T16:00:00Z"))!;
    expect(Math.abs(minutes(ny.sunrise) - (9 * 60 + 25))).toBeLessThanOrEqual(5);
    expect(Math.abs(minutes(ny.sunset) - 31)).toBeLessThanOrEqual(5);
  });

  it("gives the day nearest the moment, either side of the UTC day", () => {
    // Los Angeles at 9 p.m. Dec. 16, already Dec. 17 in UTC: that evening's sunset, the next sunrise.
    const evening = new Date("2026-12-17T05:00:00Z");
    const la = sunTimes(34.05, -118.24, evening)!;
    expect(Date.parse(la.sunset)).toBeLessThan(evening.getTime());
    expect(evening.getTime() - Date.parse(la.sunset)).toBeLessThan(5 * 3_600_000);
    expect(Date.parse(la.sunrise) - evening.getTime()).toBeLessThan(11 * 3_600_000);
    expect(la.twilight).toBeGreaterThanOrEqual(25);
    expect(la.twilight).toBeLessThanOrEqual(35);
    // Auckland at 8 a.m. Dec. 17 (19:00 UTC on the 16th): that day's sun, already up.
    const morning = new Date("2026-12-16T19:00:00Z");
    const akl = sunTimes(-36.85, 174.76, morning)!;
    expect(Date.parse(akl.sunrise)).toBeLessThan(morning.getTime());
    expect(Date.parse(akl.sunset)).toBeGreaterThan(morning.getTime());
    expect(Date.parse(akl.sunset) - morning.getTime()).toBeLessThan(14 * 3_600_000);
  });

  it("keeps the night when the forecast is missing", () => {
    // Before dawn in Los Angeles: night by the astronomy, morning by the old fallback.
    const at = new Date("2026-12-16T14:02:00Z");
    const tz = "America/Los_Angeles";
    expect(moodOf(at, tz, sunTimes(34.05, -118.24, at))).toBe("night");
    expect(moodOf(at, tz, null)).toBe("morning");
  });

  it("gives times to the minute, no finer", () => {
    const s = sunTimes(51.48, 0, new Date("2026-12-16T12:00:00Z"))!;
    expect(Date.parse(s.sunrise) % 60_000).toBe(0);
    expect(Date.parse(s.sunset) % 60_000).toBe(0);
  });

  it("has none where the sun doesn't rise or set", () => {
    expect(sunTimes(80, 0, new Date("2026-12-16T12:00:00Z"))).toBeNull();
    expect(sunTimes(80, 0, new Date("2026-06-21T12:00:00Z"))).toBeNull();
  });
});

describe("the sun the TV keeps", () => {
  const sun = (sunrise: string) => ({ sunrise, sunset: sunrise });
  const now = new Date("2026-12-16T14:00:00Z");
  const forecast = sun("2026-12-16T15:33:00Z");
  const astronomy = sun("2026-12-16T15:35:00Z");

  it("takes the forecast's when it comes", () => {
    expect(keptSun(sun("2026-12-15T15:32:00Z"), forecast, astronomy, now)).toBe(forecast);
  });

  it("keeps a recent one over the astronomy, so the paper never flips between them", () => {
    const prev = sun("2026-12-15T15:32:00Z");
    expect(keptSun(prev, null, astronomy, now)).toBe(prev);
  });

  it("lets an old one go for the astronomy, so the night never drifts", () => {
    expect(keptSun(sun("2026-12-10T15:30:00Z"), null, astronomy, now)).toBe(astronomy);
    // With nothing else, even an old one beats none.
    const old = sun("2026-12-10T15:30:00Z");
    expect(keptSun(old, null, null, now)).toBe(old);
    expect(keptSun(null, null, astronomy, now)).toBe(astronomy);
  });
});
