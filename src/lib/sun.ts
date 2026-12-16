// Civil twilight: how long the light lasts after sunset (and comes before
// sunrise), from the sun's height alone. Open-Meteo gives sunrise and sunset
// but not twilight, so a little spherical astronomy on the server fills it in.
// The same astronomy gives sunrise and sunset themselves, for the night
// when the forecast is missing (it never needs the network).

const RAD = Math.PI / 180;
/** The sun's center at sunrise and sunset (refraction and its half-width). */
const HORIZON = -0.833;
/** Civil twilight ends when the sun is six degrees down. */
const CIVIL = -6;

/** The sun's declination on a date, degrees (good to about half a degree). */
export function declination(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = (date.getTime() - start) / 86_400_000;
  return -23.44 * Math.cos(((2 * Math.PI) / 365.24) * (day + 10));
}

/** The sun's hour angle at a given height, degrees; null if it never gets there. */
function hourAngle(lat: number, dec: number, height: number): number | null {
  const c =
    (Math.sin(height * RAD) - Math.sin(lat * RAD) * Math.sin(dec * RAD)) /
    (Math.cos(lat * RAD) * Math.cos(dec * RAD));
  return c < -1 || c > 1 ? null : Math.acos(c) / RAD;
}

/**
 * Minutes of civil twilight at a latitude on a date: about 24 at the equator,
 * 27 to 40 in the mid-latitudes. Where the sun never sinks six degrees (a
 * northern summer) or never rises, the dusk is long; it's held to 90.
 */
export function civilTwilight(lat: number, date: Date): number {
  const dec = declination(date);
  const set = hourAngle(lat, dec, HORIZON);
  const civil = hourAngle(lat, dec, CIVIL);
  if (set === null || civil === null) return 90;
  // The sun turns fifteen degrees an hour.
  return Math.min(Math.max(Math.round(((civil - set) / 15) * 60), 15), 90);
}

/** The equation of time on a date, minutes: how far the sun runs ahead of the clock. */
function equationOfTime(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const b = ((2 * Math.PI) / 364) * ((date.getTime() - start) / 86_400_000 - 81);
  return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
}

/**
 * Sunrise and sunset around a moment, at a latitude and longitude (east
 * positive), good to a few minutes: enough to keep the night honest when
 * the forecast is gone. Where the sun never sets or never rises, null.
 */
export function sunTimes(
  lat: number,
  lon: number,
  at: Date,
): { sunrise: string; sunset: string; twilight: number } | null {
  // The sun's noon there, in UTC, on the day nearest `at`.
  const day = Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate());
  let noon = day + (12 * 60 - lon * 4 - equationOfTime(at)) * 60_000;
  if (noon - at.getTime() > 43_200_000) noon -= 86_400_000;
  else if (at.getTime() - noon > 43_200_000) noon += 86_400_000;
  const half = hourAngle(lat, declination(new Date(noon)), HORIZON);
  if (half === null) return null;
  // The sun turns fifteen degrees an hour.
  const ms = (half / 15) * 3_600_000;
  // To the minute, like the forecast's: the math is good to a few, and finer
  // times would give away the very spot they were worked out for.
  const minute = (t: number) => new Date(Math.round(t / 60_000) * 60_000).toISOString();
  return {
    sunrise: minute(noon - ms),
    sunset: minute(noon + ms),
    twilight: civilTwilight(lat, new Date(noon)),
  };
}

type Sun = { sunrise: string; sunset: string; twilight?: number };

/**
 * The sun the TV keeps after a refresh: the forecast's when it came; else
 * the last known while it's recent (sunrise and sunset barely move in a day,
 * and keeping it never flips the paper between two sources); else the
 * astronomy that came with the refresh, so a long outage never lets the
 * night drift.
 */
export function keptSun<T extends Sun>(
  prev: T | null,
  forecast: T | null,
  astronomy: T | null,
  now: Date,
): T | null {
  if (forecast) return forecast;
  const recent = prev && now.getTime() - Date.parse(prev.sunrise) < 36 * 3_600_000;
  return (recent ? prev : null) ?? astronomy ?? prev;
}
