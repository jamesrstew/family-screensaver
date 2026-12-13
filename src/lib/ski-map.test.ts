import { describe, expect, it } from "vitest";
import { forestOf, inside, labelsOf, toSegment, towersOf } from "./ski-map";
import type { SkiMap } from "./types";

// A made-up cone (never the family's mountain).
const MAP: SkiMap = {
  view: [0, 0, 1000, 600],
  treeline: [
    [500, 60],
    [650, 250],
    [500, 300],
    [350, 250],
  ],
  roads: [
    [
      [100, 200],
      [500, 40],
      [900, 200],
    ],
  ],
  lodges: [[500, 560]],
  lifts: {
    Main: [
      [500, 560],
      [520, 290],
    ],
    Side: [
      [800, 520],
      [640, 300],
    ],
  },
};

const firs = (d: string) =>
  [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)V/g)].map(
    (m) => [Number(m[1]), Number(m[2])] as [number, number],
  );

describe("forestOf", () => {
  const d = forestOf(MAP, [[0, 0, 200, 120]]);
  const at = firs(d);

  it("plants a forest, the same every time", () => {
    expect(at.length).toBeGreaterThan(100);
    expect(forestOf(MAP, [[0, 0, 200, 120]])).toBe(d);
  });

  it("keeps off the open slopes, the lifts, the lodges, the title, and above the roads", () => {
    for (const p of at) {
      expect(inside(p, MAP.treeline)).toBe(false);
      for (const l of Object.values(MAP.lifts)) expect(toSegment(p, l)).toBeGreaterThan(7);
      expect(Math.hypot(p[0] - 500, p[1] - 560)).toBeGreaterThan(26);
      expect(p[0] < 200 && p[1] < 120).toBe(false);
      // Below the roads: 40 at the middle, 200 at either end, and none past their ends.
      const top = p[0] < 500 ? 200 - ((p[0] - 100) / 400) * 160 : 40 + ((p[0] - 500) / 400) * 160;
      expect(p[0]).toBeGreaterThanOrEqual(100);
      expect(p[0]).toBeLessThanOrEqual(900);
      expect(p[1]).toBeGreaterThan(top);
    }
  });
});

describe("labelsOf", () => {
  type P = [number, number];
  const A: [P, P] = [
    [100, 500],
    [200, 100],
  ];
  const B: [P, P] = [
    [140, 500],
    [240, 110],
  ];
  const view: [number, number, number, number] = [0, 0, 1000, 600];
  const boxOf = (l: { x: number; y: number; end: boolean }, text: string) => {
    const w = text.length * 31 * 0.56;
    return [l.end ? l.x - w : l.x, l.y + 6 - 31 * 0.95, w, 31 * 1.1] as const;
  };
  const hits = (b: readonly number[], [p, q]: [P, P]) =>
    Array.from({ length: 101 }, (_, i) => [
      p[0] + ((q[0] - p[0]) * i) / 100,
      p[1] + ((q[1] - p[1]) * i) / 100,
    ]).some(([x, y]) => x > b[0] && x < b[0] + b[2] && y > b[1] && y < b[1] + b[3]);

  it("sets labels apart, off every running lift but their own, and on the sheet", () => {
    const out = labelsOf(
      [
        { name: "A", text: ["Alpha"], line: A },
        { name: "B", text: ["Bravo"], line: B },
      ],
      31,
      { view, across: [A, B] },
    );
    expect(out).toHaveLength(2);
    const [a, b] = [boxOf(out[0], "Alpha"), boxOf(out[1], "Bravo")];
    expect(
      a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3],
    ).toBe(false);
    expect(hits(a, B)).toBe(false);
    expect(hits(b, A)).toBe(false);
    for (const x of [a, b]) {
      expect(x[0]).toBeGreaterThanOrEqual(0);
      expect(x[0] + x[2]).toBeLessThanOrEqual(1000);
    }
  });

  it("drops the wind line, then the label, rather than overlap", () => {
    // The whole sheet kept clear: nothing fits.
    const none = labelsOf([{ name: "A", text: ["Alpha", "SW 40 mph"], line: A }], 31, {
      view,
      clear: [[0, 0, 1000, 600]],
    });
    expect(none).toEqual([]);
    // Room for one line only, just off A's top on the right.
    const one = labelsOf([{ name: "A", text: ["Alpha", "SW 40 mph"], line: A }], 31, {
      view: [0, 60, 1000, 70],
    });
    expect(one.map((l) => l.lines)).toEqual([1]);
  });
});

describe("towersOf", () => {
  it("ticks a lift from its foot to its top", () => {
    const d = towersOf(
      [
        [0, 0],
        [0, 100],
      ],
      34,
    );
    expect(d.match(/M/g)).toHaveLength(4);
  });
});
