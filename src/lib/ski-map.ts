import { rng } from "./organic";
import type { SkiMap } from "./types";

/*
 * The mountain's drawing, worked out from its map (SKI_MAP): pure, for the
 * page to ink. The map gives only the lines that say which mountain it is
 * (the tree line, the lifts, the roads); the forest is scattered here, the
 * same every time, smaller up the slope as it goes away.
 */

type Point = [number, number];

/** Whether a point is inside a polygon (even-odd). */
export function inside([x, y]: Point, poly: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** How far a point is from a segment. */
export function toSegment([x, y]: Point, [a, b]: [Point, Point]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
  return Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy));
}

/**
 * The roads round the mountain as the forest's far edge: at each x, the
 * highest of them (gaps between roads bridged), and nothing beyond their ends.
 */
function edgeOf(map: SkiMap): (x: number) => number {
  const pts = (map.roads ?? []).flat().sort((a, b) => a[0] - b[0]);
  if (!pts.length) return () => -Infinity;
  // The highest road in each stretch of 24, then straight between them.
  const steps: Point[] = [];
  for (const [x, y] of pts) {
    const last = steps.at(-1);
    if (last && x - last[0] < 24) last[1] = Math.min(last[1], y);
    else steps.push([x, y]);
  }
  return (x) => {
    if (x < steps[0][0] || x > steps.at(-1)![0]) return Infinity;
    const i = steps.findIndex((p) => p[0] >= x);
    if (i <= 0) return steps[0][1];
    const [a, b] = [steps[i - 1], steps[i]];
    return a[1] + ((x - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]);
  };
}

/** How much larger than their row's spacing the firs are drawn: few, and big enough to read. */
const GROW = 1.3;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * The forest as one engraved path: a sparse scatter of firs, a trunk and two tiers each,
 * outside the open upper slopes, clear of the lift lines and lodges, below
 * the roads round the mountain, thinning out toward the sheet's edges, and
 * out of any place kept clear (a title).
 */
export function forestOf(map: SkiMap, clear: [number, number, number, number][] = []): string {
  const [vx, vy, vw, vh] = map.view;
  const next = rng(1);
  const lifts = Object.values(map.lifts);
  const edge = edgeOf(map);
  const out: string[] = [];
  // Rows down the slope, each a little nearer: the firs grow and spread out.
  for (let y = vy + 8; y < vy + vh;) {
    const near = (y - vy) / vh;
    const h = 7 + 10 * near;
    for (let x = vx + next() * h; x < vx + vw; x += h * (1.1 + next() * 0.6)) {
      const p: Point = [x + (next() - 0.5) * h * 0.6, y + (next() - 0.5) * h * 0.5];
      // Thinner toward the sheet's edges, and toward the roads, so the forest fades rather than stops.
      const top = edge(p[0]);
      const fade =
        smooth(Math.min(p[0] - vx, vx + vw - p[0], vy + vh - p[1]) / 160) *
        smooth((p[1] - top - 4) / 50);
      if (next() > 0.2 * fade) continue;
      if (inside(p, map.treeline)) continue;
      if (lifts.some((l) => toSegment(p, l) < 7 + h * 0.4 * GROW)) continue;
      if ((map.lodges ?? []).some((l) => Math.hypot(p[0] - l[0], p[1] - l[1]) < 26 * GROW))
        continue;
      if (
        // A fir stands up from its foot: none whose crown would reach into the box.
        clear.some(
          ([cx, cy, cw, ch]) =>
            p[0] > cx && p[0] < cx + cw && p[1] > cy && p[1] < cy + ch + h * GROW * 1.2,
        )
      )
        continue;
      out.push(fir(p, GROW * h * (0.8 + next() * 0.4)));
    }
    y += h * 0.85;
  }
  return out.join("");
}

const r = (n: number) => Math.round(n * 10) / 10;

/** One fir, standing at [x, y], h tall. */
function fir([x, y]: Point, h: number): string {
  const w = h * 0.42;
  return (
    `M${r(x)} ${r(y)}V${r(y - h)}` +
    `M${r(x - w * 0.6)} ${r(y - h * 0.42)}L${r(x)} ${r(y - h * 0.95)}L${r(x + w * 0.6)} ${r(y - h * 0.42)}` +
    `M${r(x - w)} ${r(y - h * 0.08)}L${r(x)} ${r(y - h * 0.6)}L${r(x + w)} ${r(y - h * 0.08)}`
  );
}

/** A lift's towers: short ticks across its line, every so often, foot to top. */
export function towersOf([a, b]: [Point, Point], every = 34, half = 4): string {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!len) return "";
  const [ux, uy] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const n = Math.max(1, Math.round(len / every));
  let d = "";
  for (let i = 0; i <= n; i++) {
    const [x, y] = [a[0] + (ux * len * i) / n, a[1] + (uy * len * i) / n];
    // The terminals, at either end, a little wider.
    const k = i === 0 || i === n ? half * 1.8 : half;
    d += `M${r(x - uy * k)} ${r(y + ux * k)}L${r(x + uy * k)} ${r(y - ux * k)}`;
  }
  return d;
}

/** A lift's label: where it's set, which way it runs from there, and how many of its lines fit. */
export type Label = { name: string; x: number; y: number; end: boolean; lines: number };

type Box = [number, number, number, number];

/**
 * Where each lift's label goes: off its top, on the side it leans away
 * from, else the other, else nudged lower or higher, else further down it,
 * to its foot; wherever it stays on the sheet and covers no label set before
 * it (the first in the list are set first), no running lift but its own
 * (`across`), no mark (`marks`: the ridge, the summit, the lodges), and no box
 * kept clear (`clear`: the title). Where nothing fits, the wind line goes;
 * then a running lift's name may cross another lift; else the label goes. Sizes are the map's units.
 */
export function labelsOf(
  wanted: { name: string; text: string[]; line: [Point, Point] }[],
  size: number,
  o: { view: SkiMap["view"]; across?: [Point, Point][]; marks?: Point[]; clear?: Box[] },
): Label[] {
  const [vx, vy, vw, vh] = o.view;
  // Points along the running lifts, with whose they are, and the other marks.
  const along = (o.across ?? []).flatMap(([a, b], i) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8);
    return Array.from({ length: n + 1 }, (_, j) => ({
      of: i,
      p: [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n] as Point,
    }));
  });
  const marks = [...along, ...(o.marks ?? []).map((p) => ({ of: -1, p }))];
  const boxes: Box[] = [...(o.clear ?? [])];
  const out: Label[] = [];
  for (const { name, text, line } of wanted) {
    const [a, b] = line;
    const own = (o.across ?? []).indexOf(line);
    const lean = b[0] >= a[0];
    const at = (t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const place = (lines: number, overLifts = false): Label | null => {
      // Widths run a little wide of the face's average letter, so the boxes err roomy.
      const w = Math.max(...text.slice(0, lines).map((t) => t.length)) * size * 0.56;
      const h = lines * size * 1.1;
      const box = ([px, py]: Point, end: boolean, dy: number): Box => {
        const x = px + (end ? -14 : 14);
        return [end ? x - w : x, py - size * 0.95 + dy, w, h];
      };
      const fits = ([x, y, bw, bh]: Box) =>
        x >= vx &&
        y >= vy &&
        x + bw <= vx + vw &&
        y + bh <= vy + vh &&
        !boxes.some(
          ([ox, oy, ow, oh]) => x < ox + ow && ox < x + bw && y < oy + oh && oy < y + bh,
        ) &&
        !marks.some(
          (m) =>
            m.of !== own &&
            !(overLifts && m.of >= 0) &&
            m.p[0] > x - 4 &&
            m.p[0] < x + bw + 4 &&
            m.p[1] > y - 4 &&
            m.p[1] < y + bh + 4,
        );
      for (const t of [1, 0.75, 0.5, 0.25, 0])
        for (const dy of [0, h, -h, 2 * h])
          for (const end of [!lean, lean]) {
            const p = at(t);
            const bx = box(p, end, dy);
            if (!fits(bx)) continue;
            boxes.push(bx);
            return { name, x: p[0] + (end ? -14 : 14), y: p[1] - 6 + dy, end, lines };
          }
      return null;
    };
    // A running lift's name, last of all, may cross another lift (its rim of paper keeps it legible).
    const label =
      place(text.length) ??
      (text.length > 1 ? place(1) : null) ??
      (own >= 0 ? place(1, true) : null);
    if (label) out.push(label);
  }
  return out;
}
