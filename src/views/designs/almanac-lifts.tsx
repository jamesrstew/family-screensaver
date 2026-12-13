import { useCover } from "@/components/cover";
import { Ink } from "@/components/Ink";
import { GUSTY, lineOf } from "@/lib/ski";
import { forestOf, labelsOf, towersOf, type Label } from "@/lib/ski-map";
import { clock, dayKey, weekdayOf } from "@/lib/time";
import type { Ski, SkiLift, SkiMap } from "@/lib/types";

/*
 * The home mountain's lifts (DOCTRINE §2), in ski season: the mountain drawn
 * in ink (its forest, the shade on its open upper slopes, the roads round
 * it, its lodges), each lift on it as it stands: running in full ink, held in
 * a broken line, closed faint. Where a sensor sits at a lift's top, its wind,
 * since the wind is what closes lifts. Only the lifts running or held are
 * named, and those with wind up top; the one accent is a held lift, else the
 * worst gust.
 */

type Point = [number, number];

// The content box, in px at 1080p (120 x 67.5 rem less the margins), and the
// size its labels are read at from the couch: 2.5 rem (DOCTRINE §11).
const BOX = { w: 109 * 16, h: 61.5 * 16 };
const LABEL_PX = 2.5 * 16;
/** The title's corner, in rem: no tree grows there and no label goes. */
const TITLE_REM = { w: 34, h: 10 };

/** The map's units per px on the sheet, as the drawing is fitted to it. */
export const unitsPerPx = (m: SkiMap) => 1 / Math.min(BOX.w / m.view[2], BOX.h / m.view[3]);

/** The title's corner, in the map's units (the drawing is centered in the box). */
function titleOf(m: SkiMap): [number, number, number, number] {
  const u = unitsPerPx(m);
  const [vx, vy, vw, vh] = m.view;
  const x0 = vx + vw / 2 - (BOX.w * u) / 2;
  const y0 = vy + vh / 2 - (BOX.h * u) / 2;
  return [x0, y0, TITLE_REM.w * 16 * u, TITLE_REM.h * 16 * u];
}

// The forest is the same every time for a drawing: worked out once, not each snapshot.
let planted: { key: string; d: string } | null = null;
function forest(m: SkiMap): string {
  const key = JSON.stringify([m.view, m.treeline, m.roads, m.lodges, m.lifts]);
  if (planted?.key !== key) planted = { key, d: forestOf(m, [titleOf(m)]) };
  return planted.d;
}

/** When the resort last said, with the day if it wasn't today. */
function asOf(at: string, now: Date, tz: string): string {
  const when = new Date(at);
  const day = dayKey(when, tz);
  return `As of ${day === dayKey(now, tz) ? "" : `${weekdayOf(day)} `}${clock(when, tz)}`;
}

export function Lifts({ ski, now, tz }: { ski: Ski; now: Date; tz: string }) {
  const map = ski.map;
  const lifts = ski.lifts ?? [];
  // Drawn on the mountain's own paper: the sky steps away.
  useCover(Boolean(map && lifts.length));
  // A blip in the feed leaves nothing to say, never "no lifts running".
  if (!map || !lifts.length) return null;
  const drawn = lifts
    .map((l) => ({ l, line: lineOf(map, l.name) }))
    .filter((x): x is { l: SkiLift; line: [Point, Point] } => Boolean(x.line));
  // Counted from the resort's list, so a lift missing from the drawing still counts.
  const running = lifts.filter((l) => l.status === "open").length;
  const winds = ski.winds ?? {};
  const held = drawn.find(({ l }) => l.status === "hold")?.l.name;
  const worst = drawn
    .filter(({ l }) => winds[l.name])
    .sort((a, b) => winds[b.l.name].hi - winds[a.l.name].hi)[0];
  const accent = held
    ? held
    : worst && winds[worst.l.name].hi >= GUSTY
      ? `wind:${worst.l.name}`
      : null;
  const size = LABEL_PX * unitsPerPx(map);
  const [vx, vy, vw, vh] = map.view;

  // The named: lifts running or held (never a carpet), then those with wind up top.
  const textOf = (l: SkiLift) => {
    const w = winds[l.name];
    const named = l.status !== "closed" && !l.carpet;
    const gust = w && w.hi >= 3 ? `${w.dir ? `${w.dir} ` : ""}${w.hi} mph` : null;
    if (!named && !gust) return null;
    return [l.status === "hold" ? `${l.name}, held` : l.name, ...(gust ? [gust] : [])];
  };
  const wanted = drawn
    .map(({ l, line }) => ({ name: l.name, line, text: textOf(l), closed: l.status === "closed" }))
    .filter((x): x is typeof x & { text: string[] } => x.text != null)
    .sort((a, b) => Number(a.closed) - Number(b.closed));
  const labels = labelsOf(wanted, size, {
    view: map.view,
    across: drawn.filter(({ l }) => l.status !== "closed").map(({ line }) => line),
    marks: [...(map.ridge ?? []), ...(map.lodges ?? []), ...(map.summit ? [map.summit] : [])],
    clear: [titleOf(map)],
  });
  // What the lifts layer says, all of it: any change re-inks it, labels and all.
  const said = drawn
    .map(({ l }) => `${l.name}:${l.status}:${textOf(l)?.join("/") ?? ""}`)
    .join("|");

  return (
    <div className="relative h-full w-full">
      <Ink order={0} mode="seep" sheet className="absolute inset-0">
        <svg
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden
        >
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={forest(map)} stroke="var(--ink-faint)" strokeWidth={1.1} />
            {map.hatch ? <path d={map.hatch} stroke="var(--ink-faint)" strokeWidth={0.8} /> : null}
            {map.roads?.map((road, i) => (
              <polyline
                key={i}
                points={road.map((p) => p.join(",")).join(" ")}
                stroke="var(--ink-faint)"
                strokeWidth={1.4}
                strokeDasharray="6 5"
              />
            ))}
            {map.ridge ? (
              <polyline
                points={map.ridge.map((p) => p.join(",")).join(" ")}
                stroke="var(--ink-soft)"
                strokeWidth={1.2}
              />
            ) : null}
            {map.lodges?.map(([x, y], i) => (
              <path
                key={i}
                d={`M${x - 9} ${y + 6}V${y - 3}L${x} ${y - 11}L${x + 9} ${y - 3}V${y + 6}Z`}
                stroke="var(--ink-soft)"
                strokeWidth={1.4}
              />
            ))}
            {map.summit ? (
              <path
                d={`M${map.summit[0] - 10} ${map.summit[1] + 4}L${map.summit[0]} ${map.summit[1] - 9}L${map.summit[0] + 10} ${map.summit[1] + 4}`}
                stroke="var(--ink)"
                strokeWidth={1.6}
              />
            ) : null}
          </g>
        </svg>
      </Ink>

      <Ink order={1} mode="seep" k={said} plain sheet className="absolute inset-0">
        <svg
          viewBox={`${vx} ${vy} ${vw} ${vh}`}
          className="h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          aria-hidden
        >
          {drawn.map(({ l, line }) => (
            <Lift
              key={l.name}
              lift={l}
              line={line}
              size={size}
              loud={accent === l.name}
              windLoud={accent === `wind:${l.name}`}
              label={labels.find((x) => x.name === l.name)}
              text={textOf(l)}
            />
          ))}
        </svg>
      </Ink>

      <Ink
        order={2}
        mode="seep"
        k={`${running}/${lifts.length}|${ski.liftsAt ?? ""}`}
        className="absolute top-0 left-0"
      >
        <p className="text-[3rem] leading-none whitespace-nowrap text-ink italic">{ski.name}</p>
        <p className="mt-[1rem] text-[2.5rem] leading-none text-ink-soft">
          {running ? `${running} of ${lifts.length} lifts running` : "No lifts running"}
        </p>
        {ski.liftsAt ? (
          <p className="mt-[0.8rem] text-[1.85rem] leading-none text-ink-faint">
            {asOf(ski.liftsAt, now, tz)}
          </p>
        ) : null}
      </Ink>
    </div>
  );
}

/** One lift: its line and towers (when it runs or waits), and its label: its name, and the wind at its top. */
function Lift({
  lift,
  line,
  size,
  loud,
  windLoud,
  label,
  text,
}: {
  lift: SkiLift;
  line: [Point, Point];
  size: number;
  loud: boolean;
  windLoud: boolean;
  label?: Label;
  text: string[] | null;
}) {
  const [a, b] = line;
  const on = lift.status === "open";
  const hold = lift.status === "hold";
  const closed = !on && !hold;
  const color = loud ? "var(--accent)" : closed ? "var(--ink-faint)" : "var(--ink)";
  return (
    <g>
      <line
        x1={a[0]}
        y1={a[1]}
        x2={b[0]}
        y2={b[1]}
        stroke={color}
        strokeWidth={on ? 3.2 : hold ? 2.6 : 1.6}
        strokeDasharray={hold ? "10 7" : on ? undefined : "2 6"}
        strokeLinecap="round"
      />
      {closed ? null : (
        <path d={towersOf(line)} stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      )}
      {label && text ? (
        <text
          x={label.x}
          y={label.y}
          fontSize={size}
          textAnchor={label.end ? "end" : "start"}
          fill={loud ? "var(--accent)" : closed ? "var(--ink-soft)" : "var(--ink)"}
          // A rim of paper round the letters, so they read over the forest and the lines.
          stroke="var(--paper)"
          strokeWidth={size * 0.22}
          strokeLinejoin="round"
          paintOrder="stroke"
        >
          {text.slice(0, label.lines).map((t, i) => (
            <tspan
              key={i}
              x={label.x}
              dy={i ? size * 1.05 : 0}
              fontStyle={i ? undefined : "italic"}
              fill={i && windLoud ? "var(--accent)" : i ? "var(--ink-soft)" : undefined}
            >
              {t}
            </tspan>
          ))}
        </text>
      ) : null}
    </g>
  );
}
