import { beforeEach, describe, expect, it } from "vitest";
import { LEVEL_DAY, LEVEL_NIGHT, LEVEL_TWILIGHT, levelAt } from "./nature";
import {
  COMPRESSOR,
  PRE_GAIN_MAX,
  SHELF_DB,
  ambientOf,
  prepareAmbient,
  resetAmbient,
  setAudible,
  soundOf,
  stranded,
  checkAmbient,
  type Ctx,
} from "./ambient";

describe("the clips' level", () => {
  it("follows the paper: the day's, twilight's while the sky changes, night's once dark", () => {
    const dusk = { side: "dusk", depth: 0.3 };
    expect(levelAt("afternoon", null)).toBe(LEVEL_DAY);
    expect(levelAt("evening", dusk)).toBe(LEVEL_TWILIGHT);
    // Past the turn the paper is night's, twilight or not: the softest.
    expect(levelAt("night", dusk)).toBe(LEVEL_NIGHT);
    expect(levelAt("night", null)).toBe(LEVEL_NIGHT);
    expect(LEVEL_DAY > LEVEL_TWILIGHT && LEVEL_TWILIGHT > LEVEL_NIGHT).toBe(true);
  });

  it("through the graph: the clip's gain first (capped), the hour's level last", () => {
    expect(soundOf(0.5, LEVEL_DAY, true)).toEqual({
      pre: 0.5,
      out: LEVEL_DAY,
      volume: 1,
      plain: false,
    });
    expect(soundOf(14, LEVEL_NIGHT, true).pre).toBe(PRE_GAIN_MAX);
    expect(soundOf(undefined, LEVEL_TWILIGHT, true).pre).toBe(1);
  });

  it("without it: the element's volume alone, never past full", () => {
    expect(soundOf(0.5, LEVEL_DAY, false).volume).toBeCloseTo(0.11);
    expect(soundOf(14, LEVEL_DAY, false).volume).toBe(1);
    expect(soundOf(-3, LEVEL_NIGHT, false).volume).toBe(LEVEL_NIGHT);
  });
});

// Time passing for the stand-in contexts' clocks.
const clocks: ((ms: number) => void)[] = [];
const passing = (ms: number) => {
  clocks.forEach((tick) => tick(ms));
  return Promise.resolve();
};

// A stand-in AudioContext that records what's made and how it's wired.
type Fake = { connect: (to: Fake) => Fake; name: string; [k: string]: unknown };
function fakeContext(
  opts: { state?: AudioContextState; failAt?: string; wakes?: boolean; frozen?: boolean } = {},
) {
  const made: string[] = [];
  const wired: string[] = [];
  const nodes: Record<string, Fake> = {};
  const param = () => ({
    value: 0,
    cancelScheduledValues: () => {},
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
  });
  const node = (name: string, extra: Record<string, unknown> = {}): Fake => {
    if (opts.failAt === name) throw new Error(`no ${name}`);
    made.push(name);
    const n: Fake = (nodes[name] = {
      ...extra,
      name,
      connect: (to: Fake) => {
        if (opts.failAt === `${name}→${to.name}`) throw new Error("won't wire");
        wired.push(`${name}→${to.name}`);
        return to;
      },
    });
    return n;
  };
  let gains = 0;
  const ctx = {
    state: opts.state ?? "running",
    // Its clock moves only as time passes (`passing`), while it runs, unless frozen.
    currentTime: 0,
    closed: false,
    close() {
      this.closed = true;
      return Promise.resolve();
    },
    destination: { name: "speakers", connect: () => ({}) } as unknown as Fake,
    resume() {
      if (opts.wakes) this.state = "running";
      return Promise.resolve();
    },
    suspend() {
      this.state = "suspended";
      return Promise.resolve();
    },
    createMediaElementSource: () => node("source"),
    createGain: () => node(gains++ === 0 ? "pre" : "level", { gain: param() }),
    createBiquadFilter: () => node("shelf", { frequency: param(), gain: param(), type: "" }),
    createDynamicsCompressor: () =>
      node("compressor", {
        threshold: param(),
        knee: param(),
        ratio: param(),
        attack: param(),
        release: param(),
      }),
  };
  clocks.push((ms) => {
    if (ctx.state === "running" && !opts.frozen) ctx.currentTime += ms / 1000;
  });
  type Stand = Omit<Ctx, "currentTime" | "state"> & {
    currentTime: number;
    state: string;
    closed: boolean;
  };
  return { ctx: ctx as unknown as Stand & Ctx, made, wired, nodes };
}

describe("the three sounds", () => {
  it("full is the clip as recorded; off is silent; soft is the default", () => {
    expect(soundOf(0.5, LEVEL_DAY, true, "full")).toEqual({
      pre: 1,
      out: 1,
      volume: 1,
      plain: true,
    });
    expect(soundOf(0.5, LEVEL_DAY, false, "full").volume).toBe(1);
    expect(soundOf(0.5, LEVEL_DAY, true, "off").out).toBe(0);
    expect(soundOf(0.5, LEVEL_DAY, false, "off").volume).toBe(0);
    expect(soundOf(0.5, LEVEL_DAY, true)).toEqual(soundOf(0.5, LEVEL_DAY, true, "soft"));
  });
});

// Ready an element, with time passing for the stand-in clocks, not the real one.
const prep = (el: HTMLMediaElement, make: () => Ctx | null) => prepareAmbient(el, make, passing);

describe("the ambient graph", () => {
  beforeEach(() => {
    resetAmbient();
    clocks.length = 0;
  });
  const video = () => ({}) as HTMLMediaElement;

  it("builds everything first and takes the clip last, then wires it through", async () => {
    const { ctx, made, wired, nodes } = fakeContext();
    const el = video();
    const g = await prep(el, () => ctx);
    expect(g).not.toBeNull();
    expect(made.at(-1)).toBe("source");
    expect(wired).toEqual([
      "pre→shelf",
      "shelf→compressor",
      "compressor→level",
      "level→speakers",
      "source→pre",
    ]);
    // The next clip in the same window: the same graph, never captured twice.
    expect(await prep(el, () => ctx)).toBe(g);
    expect(made.filter((m) => m === "source")).toHaveLength(1);
    expect(ambientOf(el)).toBe(g);
    // Full sound flattens the shelf and compressor; gentle gives them back.
    const value = (node: string, k: string) => (nodes[node][k] as { value: number }).value;
    g!.plain(true);
    expect([value("shelf", "gain"), value("compressor", "ratio")]).toEqual([0, 1]);
    g!.plain(false);
    expect([value("shelf", "gain"), value("compressor", "ratio")]).toEqual([
      SHELF_DB,
      COMPRESSOR.ratio,
    ]);
  });

  it("never takes the clip if the graph fails to build: the element plays as before", async () => {
    const { ctx, made } = fakeContext({ failAt: "compressor" });
    const el = video();
    expect(await prep(el, () => ctx)).toBeNull();
    expect(made).not.toContain("source");
    expect(ambientOf(el)).toBeNull();
  });

  it("sends the clip straight to the speakers if wiring it fails after it's taken", async () => {
    const { ctx, wired } = fakeContext({ failAt: "source→pre" });
    expect(await prep(video(), () => ctx)).toBeNull();
    expect(wired).toContain("source→speakers");
  });

  it("never takes the clip into a context that won't run", async () => {
    const { ctx, made } = fakeContext({ state: "suspended", wakes: false });
    expect(await prep(video(), () => ctx)).toBeNull();
    expect(made).not.toContain("source");
  });

  it("wakes a sleeping context before taking the clip", async () => {
    const { ctx, made } = fakeContext({ state: "suspended", wakes: true });
    expect(await prep(video(), () => ctx)).not.toBeNull();
    expect(made).toContain("source");
  });

  it("falls back to the element's volume where there's no Web Audio", async () => {
    expect(await prep(video(), () => null)).toBeNull();
    resetAmbient();
    expect(
      await prep(video(), () => {
        throw new Error("no audio");
      }),
    ).toBeNull();
  });

  it("lets the context sleep once nothing is audible", async () => {
    const { ctx } = fakeContext();
    const a = video();
    const b = video();
    await prep(a, () => ctx);
    setAudible(a, true);
    setAudible(b, true);
    setAudible(a, false);
    expect(ctx.state).toBe("running");
    setAudible(b, false);
    expect(ctx.state).toBe("suspended");
  });

  it("lets a context whose clock has stopped go, and Web Audio with it", async () => {
    const dead = fakeContext({ frozen: true });
    const el = video();
    // Its clock never moves: it's let go, and the clip plays by its own volume.
    expect(await prep(el, () => dead.ctx)).toBeNull();
    expect(dead.ctx.closed).toBe(true);
    expect(dead.made).not.toContain("source");
    // No new context after that: whatever killed it may kill the next.
    let asked = 0;
    const fresh = fakeContext();
    expect(
      await prep(video(), () => {
        asked++;
        return fresh.ctx;
      }),
    ).toBeNull();
    expect(asked).toBe(0);
  });

  it("strands an element captured into a context that has since died", async () => {
    let frozen = false;
    const { ctx } = fakeContext();
    clocks.push(() => {
      if (frozen) ctx.currentTime = 0;
    });
    const el = video();
    expect(await prep(el, () => ctx)).not.toBeNull();
    expect(stranded(el)).toBe(false);
    frozen = true;
    // The next clip in the same window: the context is let go, and the element with it.
    expect(await prep(el, () => ctx)).toBeNull();
    expect(stranded(el)).toBe(true);
    expect(ambientOf(el)).toBeNull();
    // A fresh element isn't stranded: it plays by its own volume.
    const next = video();
    expect(await prep(next, () => ctx)).toBeNull();
    expect(stranded(next)).toBe(false);
  });

  it("never takes a clock stopped by sleep for a dead one", async () => {
    const { ctx } = fakeContext();
    const el = video();
    await prep(el, () => ctx);
    // As in Chrome: the clock stops at once, but the state says so only later.
    let asleep = false;
    ctx.suspend = () => {
      asleep = true;
      return new Promise(() => {});
    };
    clocks.push(() => {
      if (asleep) ctx.currentTime = 0;
    });
    setAudible(el, true);
    // Let sleep just as the next clip is readied: its clock stops, but it isn't dead.
    const other = video();
    const readied = prepareAmbient(
      other,
      () => ctx,
      async (ms) => {
        if (!asleep) setAudible(el, false);
        return passing(ms);
      },
    );
    await readied;
    expect(ctx.closed).toBe(false);
    expect(stranded(el)).toBe(false);
  });

  it("checks the context at once when a clip freezes", async () => {
    let frozen = false;
    const { ctx } = fakeContext();
    clocks.push(() => {
      if (frozen) ctx.currentTime = 0;
    });
    const el = video();
    await prep(el, () => ctx);
    // Well: nothing let go.
    expect(await checkAmbient(passing)).toBe(false);
    expect(stranded(el)).toBe(false);
    // Its clock stops: let go now, and its clip with it.
    frozen = true;
    expect(await checkAmbient(passing)).toBe(true);
    expect(stranded(el)).toBe(true);
  });

  it("wakes a sleeping context when a clip turns audible", async () => {
    const { ctx } = fakeContext({ wakes: true });
    const el = video();
    await prep(el, () => ctx);
    ctx.state = "suspended";
    setAudible(el, true);
    expect(ctx.state).toBe("running");
  });

  it("never hangs on a context that won't wake, and lets it go once a clip freezes", async () => {
    const { ctx } = fakeContext();
    const el = video();
    await prep(el, () => ctx);
    // Its audio wedged: asleep, and waking never comes.
    ctx.state = "suspended";
    ctx.resume = () => new Promise(() => {});
    expect(await prep(video(), () => ctx)).toBeNull();
    expect(stranded(el)).toBe(false);
    expect(await checkAmbient(passing)).toBe(true);
    expect(stranded(el)).toBe(true);
  });
});
