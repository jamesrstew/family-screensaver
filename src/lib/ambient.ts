/*
 * A nature clip's sound, made ambient without re-encoding: through Web Audio,
 * its gain evens it with the library, a high shelf softens shrill birdsong,
 * and a gentle compressor tames bursts; then the hour's level and the fades.
 *
 *   clip → gain (the clip's own) → high shelf → compressor → gain (the level)
 *
 * Asked for full sound, the shelf and compressor go flat and both gains go
 * to 1: the clip just as it was recorded, at the TV's own volume.
 *
 * Tuned by measurement (ffmpeg's equivalent chain over bird-heavy and water
 * clips): true peaks of birdsong fall 4–11 dB and every clip's peaks land
 * near the same height, while waterfalls and rivers lose only about 2 dB of
 * their top end against their low end, so water and wind don't go dull.
 *
 * Never silent by mistake: an element is captured (createMediaElementSource)
 * only into a running context, last, after the rest of the graph is built;
 * if wiring it fails after that, it goes straight to the speakers. Where Web
 * Audio isn't there, won't run, or won't build, the element's own volume
 * does the level, as before. A media element can be captured only once, ever,
 * so each <video> keeps its graph across clips. The context sleeps whenever
 * nothing is audible, and while the app is hidden.
 *
 * A context can die saying it's running: the TV stops taking its sound, and
 * its clock stops. A clip captured into it freezes on a black frame. So the
 * clock is watched before each clip; a stopped one is let go, and Web Audio
 * with it for the rest of the page (whatever killed it may kill the next):
 * from then on each element's own volume does the level. The elements it
 * held are stranded (theirs forever) and must be replaced by fresh ones.
 */

import type { Sound } from "./nature";

export const SHELF_HZ = 4000;
export const SHELF_DB = -4;
export const COMPRESSOR = { threshold: -28, knee: 10, ratio: 4, attack: 0.015, release: 0.4 };

/** The most the clip's own gain may lift a quiet clip (+12 dB), so its hiss stays down. */
export const PRE_GAIN_MAX = 4;

type Param = Pick<
  AudioParam,
  "value" | "cancelScheduledValues" | "setValueAtTime" | "linearRampToValueAtTime"
>;

export type AmbientGraph = {
  /** The clip's own gain, before the shelf and compressor. */
  pre: { value: number };
  /** Flatten the shelf and compressor (full sound), or give them back. */
  plain: (on: boolean) => void;
  /** Move the hour's level (the last gain) to `to` over `ms`, smoothly, on the audio clock. */
  fade: (to: number, ms: number) => void;
};

export type Ctx = Pick<
  AudioContext,
  | "createMediaElementSource"
  | "createGain"
  | "createBiquadFilter"
  | "createDynamicsCompressor"
  | "destination"
  | "resume"
  | "suspend"
  | "state"
  | "currentTime"
> & { close?: () => Promise<void> };

let shared: Ctx | null | undefined;
// An element's graph once captured; null if it was captured but couldn't be
// wired (it plays straight through); absent while it's never been captured.
const graphs = new WeakMap<HTMLMediaElement, AmbientGraph | null>();
const audible = new Set<HTMLMediaElement>();
// The context each element was captured into, and the contexts let go.
const capturedIn = new WeakMap<HTMLMediaElement, Ctx>();
const retired = new WeakSet<Ctx>();

// Times the context was let sleep: a clock that stopped because of that isn't dead.
let sleeps = 0;

/** How long a running context's clock is given to move (the TV renders its sound in blocks of about 150 ms), looked at every TICK_STEP_MS. */
export const TICK_MS = 4000;
/** How long a context is given to wake before it counts as not running. */
const WAKE_MS = 2000;
const TICK_STEP_MS = 100;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The one AudioContext, made on first need; null where there's none. */
function contextFrom(make: () => Ctx | null): Ctx | null {
  if (shared === undefined) {
    try {
      shared = make();
    } catch {
      shared = null;
    }
  }
  return shared;
}

const browserContext = (): Ctx | null => {
  const AC =
    typeof window === "undefined"
      ? undefined
      : (window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  return AC ? new AC() : null;
};

/**
 * Wire one element into a graph on a running `ctx`: everything else first,
 * the element last. Throws only before the element is captured (then it's
 * untouched); after, a failure sends it straight to the speakers.
 */
export function buildGraph(ctx: Ctx, el: HTMLMediaElement): AmbientGraph | null {
  const pre = ctx.createGain();
  const shelf = ctx.createBiquadFilter();
  shelf.type = "highshelf";
  shelf.frequency.value = SHELF_HZ;
  shelf.gain.value = SHELF_DB;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = COMPRESSOR.threshold;
  comp.knee.value = COMPRESSOR.knee;
  comp.ratio.value = COMPRESSOR.ratio;
  comp.attack.value = COMPRESSOR.attack;
  comp.release.value = COMPRESSOR.release;
  const out = ctx.createGain();
  out.gain.value = 0;
  pre.connect(shelf).connect(comp).connect(out).connect(ctx.destination);
  const source = ctx.createMediaElementSource(el);
  try {
    source.connect(pre);
  } catch {
    source.connect(ctx.destination);
    return null;
  }
  const level: Param = out.gain;
  return {
    pre: pre.gain,
    plain: (on) => {
      shelf.gain.value = on ? 0 : SHELF_DB;
      // A ratio of 1 compresses nothing, whatever the threshold.
      comp.ratio.value = on ? 1 : COMPRESSOR.ratio;
    },
    fade: (to, ms) => {
      const t = ctx.currentTime;
      level.cancelScheduledValues(t);
      level.setValueAtTime(level.value, t);
      level.linearRampToValueAtTime(to, t + ms / 1000);
    },
  };
}

/**
 * Ready an element to play: wake the context, and if it's running and the
 * element was never captured, capture it. Resolves to its graph, or null for
 * the element's own volume (no Web Audio, a context that won't run, or
 * wiring that failed). Never captures into a suspended context.
 */
export async function prepareAmbient(
  el: HTMLMediaElement,
  make: () => Ctx | null = browserContext,
  wait: (ms: number) => Promise<void> = pause,
): Promise<AmbientGraph | null> {
  const ctx = contextFrom(make);
  if (!ctx) return stranded(el) ? null : (graphs.get(el) ?? null);
  const slept = sleeps;
  // Woken even if it says it's running (a sleep may be on its way).
  await wake(ctx, wait);
  // Running, but its clock stopped: let it go, and Web Audio with it.
  if (ctx.state === "running" && (await dead(ctx, wait, slept))) {
    retire(ctx);
    return null;
  }
  if (graphs.has(el)) return stranded(el) ? null : (graphs.get(el) ?? null);
  if (ctx.state !== "running" || shared !== ctx) return null;
  try {
    const graph = buildGraph(ctx, el);
    graphs.set(el, graph);
    capturedIn.set(el, ctx);
    return graph;
  } catch {
    // Failed before the element was captured: it's untouched, and may try again.
    return null;
  }
}

/**
 * Whether a running context's clock has stopped: it hasn't moved in
 * TICK_MS, twice (woken between), and the context was neither let sleep
 * (since `slept`, when the asking began) nor left running meanwhile
 * (a clock that stopped for either isn't dead). Moves at once when well.
 */
async function dead(
  ctx: Ctx,
  wait: (ms: number) => Promise<void>,
  slept = sleeps,
): Promise<boolean> {
  const still = async () => {
    const t = ctx.currentTime;
    for (let waited = 0; waited < TICK_MS; waited += TICK_STEP_MS) {
      await wait(TICK_STEP_MS);
      if (ctx.currentTime > t || sleeps !== slept || ctx.state !== "running") return false;
    }
    return true;
  };
  // Woken once more and watched again before it's called dead.
  if (!(await still())) return false;
  await wake(ctx, wait);
  return still();
}

/** Wake the context, giving up on a waking that never comes (an audio stack that's wedged). */
const wake = (ctx: Ctx, wait: (ms: number) => Promise<void>) =>
  Promise.race([ctx.resume().catch(() => {}), wait(WAKE_MS)]);

/**
 * Whether the shared context has died (checked now, after a clip froze): if
 * so, it's let go, and Web Audio with it.
 */
export async function checkAmbient(wait: (ms: number) => Promise<void> = pause): Promise<boolean> {
  const ctx = shared;
  if (!ctx) return false;
  const slept = sleeps;
  // One that won't wake holds its clips as fast as a dead one.
  if (ctx.state !== "running") await wake(ctx, wait);
  if (ctx.state === "running" && !(await dead(ctx, wait, slept))) return false;
  if (shared === ctx) retire(ctx);
  return retired.has(ctx);
}

/** Let a dead context go, and Web Audio for the rest of the page. */
function retire(ctx: Ctx) {
  retired.add(ctx);
  if (shared === ctx) shared = null;
  audible.clear();
  ctx.close?.().catch(() => {});
}

/**
 * Whether the element was captured into a context since let go: its sound
 * (and so its picture) can never play again, and it must be replaced.
 */
export function stranded(el: HTMLMediaElement): boolean {
  const ctx = capturedIn.get(el);
  return Boolean(ctx && retired.has(ctx));
}

/** The element's graph, if it has one now (else its own volume does the level). */
export const ambientOf = (el: HTMLMediaElement): AmbientGraph | null =>
  stranded(el) ? null : (graphs.get(el) ?? null);

/** Whether this element is sounding: the context sleeps once none is. */
export function setAudible(el: HTMLMediaElement, on: boolean) {
  if (on) {
    audible.add(el);
    // Asleep since its clip was readied: wake it, or the clip can't play.
    if (shared && shared.state !== "running") shared.resume().catch(() => {});
  } else audible.delete(el);
  if (!audible.size) sleepAmbient();
}

/** Let the context sleep (nothing audible, or the app hidden). */
export function sleepAmbient() {
  if (shared && shared.state === "running") {
    sleeps++;
    shared.suspend().catch(() => {});
  }
}

/** Tests only: forget the shared context and what's audible. */
export function resetAmbient() {
  shared = undefined;
  audible.clear();
}

/**
 * How a clip with gain `gain` sounds at the hour's `level`, gently: through
 * the graph, its own gain (capped) before the compressor and the level
 * after; without it, the element's volume alone, never past full. Full: the
 * clip as recorded (no gain, a flat graph). Off: silent.
 */
export function soundOf(
  gain: number | undefined,
  level: number,
  graph: boolean,
  sound: Sound = "soft",
) {
  if (sound === "full") return { pre: 1, out: 1, volume: 1, plain: true };
  if (sound === "off") return { pre: 1, out: 0, volume: 0, plain: false };
  const g = typeof gain === "number" && gain > 0 ? gain : 1;
  return graph
    ? { pre: Math.min(g, PRE_GAIN_MAX), out: level, volume: 1, plain: false }
    : { pre: 1, out: 1, volume: Math.min(1, level * g), plain: false };
}
