import "server-only";
import { cacheLife } from "next/cache";
import {
  liftWinds,
  parseLifts,
  parseMap,
  parseReports,
  parseSensors,
  skiDays,
  streamOf,
} from "./ski";
import { within } from "./within";
import type { Ski } from "./types";

/*
 * The home mountain's feeds. Which mountain is env, never the repo (it says
 * where the family lives, DOCTRINE §17):
 *   SKI_NAME         its name, as the page writes it
 *   SKI_REPORT_URL   its staff's reports, as the resort's JSON list (newest of the mountain's own)
 *   SKI_SENSORS_URL  its sensors' latest readings, as a plain-text table
 *   SKI_AT           "lat,lon" for the forecast
 *   SKI_FEET         "base,summit" in feet (the forecast is asked at mid-mountain)
 *   SKI_SENSORS      "base,summit": which of the feed's sensors are which
 *   SKI_LIFTS_URL    its lifts and their status, as the resort's JSON list
 *   SKI_MAP          the mountain drawn, as JSON (SkiMap: traced from its trail map)
 *   SKI_CAM_URL      its camera's live stream (a YouTube address)
 *   SKI_STILLS       its cameras' stills, comma-separated (JPEGs, current whenever asked)
 * Unset name or report: no mountain; unset sensors: no line for them. Each
 * feed fails on its own, within its own few seconds. The mountain is taken to
 * keep the family's time (HOME_TIME_ZONE): its report's hour, its days.
 */

const API = "https://api.open-meteo.com/v1/forecast";
// Each feed's few seconds, inside the snapshot's budget for the whole mountain (snapshot.ts).
const FEED_MS = 4500;

export function mountain() {
  const name = process.env.SKI_NAME?.trim();
  const report = process.env.SKI_REPORT_URL?.trim();
  if (!name || !report?.startsWith("https://")) return null;
  const pair = (v: string | undefined) => {
    const [a, b] = (v ?? "").split(",").map((x) => Number(x.trim()));
    return Number.isFinite(a) && Number.isFinite(b) && (a || b) ? ([a, b] as const) : null;
  };
  const at = pair(process.env.SKI_AT);
  const feet = pair(process.env.SKI_FEET);
  const sensors = process.env.SKI_SENSORS_URL?.trim();
  const [baseName = "", summitName = ""] = (process.env.SKI_SENSORS ?? "")
    .split(",")
    .map((x) => x.trim());
  const lifts = process.env.SKI_LIFTS_URL?.trim();
  const cam = process.env.SKI_CAM_URL?.trim();
  return {
    name,
    report,
    sensors: sensors?.startsWith("https://") ? sensors : null,
    lifts: lifts?.startsWith("https://") ? lifts : null,
    map: parseMap(process.env.SKI_MAP?.trim()) ?? null,
    cam: streamOf(cam),
    stills: (process.env.SKI_STILLS ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => x.startsWith("https://")),
    at: at ? { lat: at[0], lon: at[1] } : null,
    feet: feet ? { base: feet[0], summit: feet[1] } : null,
    names: { base: baseName, summit: summitName },
  };
}

async function text(url: string): Promise<string> {
  "use cache";
  // The report comes once a morning, the sensors every few minutes.
  cacheLife({ stale: 300, revalidate: 600, expire: 3600 });
  const res = await fetch(url, { signal: AbortSignal.timeout(FEED_MS) });
  if (!res.ok) throw new Error(`ski feed ${res.status}`);
  return res.text();
}

/** A feed that changes through the day (the lifts): read again every couple of minutes. */
async function live(url: string): Promise<string> {
  "use cache";
  cacheLife({ stale: 60, revalidate: 120, expire: 900 });
  const res = await fetch(url, { signal: AbortSignal.timeout(FEED_MS) });
  if (!res.ok) throw new Error(`ski feed ${res.status}`);
  return res.text();
}

async function forecast(lat: number, lon: number, meters: number | null, timeZone: string) {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 2700 });
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: timeZone,
    temperature_unit: "fahrenheit",
    precipitation_unit: "inch",
    wind_speed_unit: "mph",
    current: "weather_code,is_day",
    hourly: "snowfall,precipitation,freezing_level_height",
    daily: "weather_code,temperature_2m_max,wind_gusts_10m_max",
    forecast_days: "7",
    // Yesterday evening's snow counts toward today.
    past_days: "1",
    ...(meters != null ? { elevation: String(Math.round(meters)) } : {}),
  });
  const res = await fetch(`${API}?${params}`, { signal: AbortSignal.timeout(FEED_MS) });
  if (!res.ok) throw new Error(`open-meteo ${res.status}`);
  return res.json();
}

const quiet = async <T>(what: string, p: Promise<T>): Promise<T | null> => {
  try {
    return await p;
  } catch (err) {
    console.error(`[ski] ${what} unavailable`, err);
    return null;
  }
};

/** The home mountain now: whatever of it answered. Null when there's no mountain. */
export async function getSki(timeZone: string, today: string): Promise<Ski | null> {
  const m = mountain();
  if (!m) return null;
  const mid = m.feet ? ((m.feet.base + m.feet.summit) / 2) * 0.3048 : null;
  const [report, sensors, sky, liftsText] = await Promise.all([
    quiet("report", within(text(m.report), FEED_MS)),
    m.sensors && (m.names.base || m.names.summit || (m.lifts && m.map))
      ? quiet("sensors", within(text(m.sensors), FEED_MS))
      : null,
    m.at ? quiet("forecast", within(forecast(m.at.lat, m.at.lon, mid, timeZone), FEED_MS)) : null,
    // The lifts are drawn only on the mountain's drawing.
    m.lifts && m.map ? quiet("lifts", within(live(m.lifts), FEED_MS)) : null,
  ]);
  let parsed = null;
  try {
    parsed = report ? (parseReports(report, timeZone) ?? null) : null;
  } catch (err) {
    // A report it can't read is left out; the sensors and forecast still come.
    console.error("[ski] report unreadable", err);
  }
  const read = sensors ? parseSensors(sensors) : {};
  const lifts = liftsText ? parseLifts(liftsText) : undefined;
  let days = null;
  try {
    // Asked in inches, the freezing level comes in feet; in anything else, rain is left unsaid.
    const feet = sky?.hourly_units?.freezing_level_height === "ft" ? m.feet : null;
    days = sky ? skiDays(sky.hourly, sky.daily, feet).filter((d) => d.date >= today) : null;
  } catch (err) {
    console.error("[ski] forecast unreadable", err);
  }
  return {
    name: m.name,
    report: parsed,
    summit: (m.names.summit && read[m.names.summit]) || null,
    base: (m.names.base && read[m.names.base]) || null,
    code: typeof sky?.current?.weather_code === "number" ? sky.current.weather_code : null,
    isDay: sky?.current?.is_day !== 0,
    days: days?.length ? days : null,
    lifts: lifts?.lifts ?? null,
    liftsAt: lifts?.at ?? null,
    liftsRead: lifts ? new Date().toISOString() : null,
    winds: lifts ? liftWinds(lifts.lifts, read) : {},
    map: m.map,
    cam: m.cam,
    stills: m.stills.length ? m.stills : null,
  };
}
