"use client";

import { useEffect, useRef, useState } from "react";
import {
  ambientOf,
  prepareAmbient,
  setAudible,
  sleepAmbient,
  soundOf,
  TICK_MS,
  checkAmbient,
  stranded,
} from "@/lib/ambient";
import {
  MANIFEST_URL,
  MODE_PRELOAD_S,
  clipsOf,
  srcOf,
  type Clip,
  type Picked,
  type Sound,
} from "@/lib/nature";

/*
 * A real place, full screen: a nature clip at its own size (1080p on a 1080p
 * TV, pixel for pixel), under the page's notes at the top (NatureStrip.tsx).
 * Asked for, nature mode plays clip after clip (nature.ts).
 *
 * The clip is loaded and seeked before its turn. When the turn comes it
 * starts, unseen; once its first frame is on the glass (the sky is already
 * gone), the clip surfaces from the paper (by opacity: the TV can't filter
 * moving pictures), its sound rising slower still. At the end it sinks
 * completely before anything else comes. A clip that won't load, never shows
 * a frame, or stalls (a drive pulled out) gives its turn back; one playing
 * when the TV leaves the app stops at once. A clip whose time stops while
 * it says it's playing (its sound stranded in a dead audio context, which
 * leaves it black) gives its turn back too, and its window gets a fresh
 * player. Never a spinner, never a black frame.
 */
const IN_MS = 4000;
/** The clip sinks no faster than the ink leaves; the screen waits for it. */
export const NATURE_OUT_MS = 4000;
const SOUND_IN_MS = 9000;
// Asked for another sound mid-clip: it changes within a breath, not a slow rise.
const SOUND_SWITCH_MS = 1500;
// Before a switch changes the clip's gain or tone, its sound dips away this
// fast: the compressor's own lift and the clip's gain never rise while it's loud.
const DIP_MS = 300;
/** The strip's ink sinking (Ink's seep, staggered), before the clip begins to. */
export const STRIP_OUT_MS = 2800;
/** From a clip's turn ending until it has gone: the strip sinks, then the picture. */
export const NATURE_GONE_MS = STRIP_OUT_MS + NATURE_OUT_MS;
const STALL_MS = 6000;
// Once playing, a clip is given time to catch up (the TV's storage is slow
// now and then): a pause mid-clip rarely means it's gone, and skipping it
// cuts a clip short. Its pauses together may last this long, no longer, so
// a clip that stutters on and on still gives way.
const STALL_MID_MS = 30_000;
// Playing, with all it needs, yet its time hasn't moved in this long: it's frozen, not slow.
const FROZEN_MS = 5000;
// The manifest is asked for again now and then: a drive can be plugged in or pulled out.
const MANIFEST_EVERY_MS = 10 * 60_000;

/** The clips the TV holds (none anywhere else); null until the first answer. */
export function useClips(): Clip[] | null {
  const [clips, setClips] = useState<Clip[] | null>(null);
  useEffect(() => {
    let alive = true;
    const read = async () => {
      try {
        const res = await fetch(MANIFEST_URL, { cache: "no-store" });
        // No manifest: no drive, or not a TV. Nothing to show.
        const next = res.ok ? clipsOf(await res.json()) : [];
        if (alive) setClips((prev) => (prev && same(prev, next) ? prev : next));
      } catch {
        // Offline or malformed: keep what we had (nothing, the first time).
        if (alive) setClips((prev) => prev ?? []);
      }
    };
    read();
    const t = window.setInterval(read, MANIFEST_EVERY_MS);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);
  return clips;
}

const same = (a: Clip[], b: Clip[]) =>
  a.length === b.length &&
  a.every(
    (c, i) =>
      c.id === b[i].id &&
      c.seconds === b[i].seconds &&
      c.place === b[i].place &&
      c.gain === b[i].gain,
  );

/**
 * The window itself. `job` is the next clip (or null); `on` says its turn
 * has come; `volume` is the hour's level (the clip's gain evens it out), and
 * `sound` how the family asked to hear it (gentle, full, or off). It
 * tells the screen when the clip is ready, when it fails, when it has played
 * to its end and sunk (`onEnd`, for a clip with an `until`), while it holds
 * the page (`onBusy`: from its first frame until it has sunk, so the sky
 * stays away for exactly that long), and its phase (`onPhase`), so the strip
 * comes only once the clip is full and sinks before it does.
 */
export type Phase = "hidden" | "surfacing" | "full" | "closing" | "sinking";

export function NatureWindow({
  job,
  on,
  volume,
  sound,
  onReady,
  onFail,
  onBusy,
  onEnd,
  onNear,
  onPhase,
}: {
  job: Picked | null;
  on: boolean;
  volume: number;
  sound: Sound;
  onReady: (n: number, id: string) => void;
  /** A clip wouldn't play, or `froze` mid-play. */
  onFail: (n: number, froze?: boolean) => void;
  onBusy: (busy: boolean) => void;
  onEnd: (n: number) => void;
  /** A whole clip is near its end: the next one may start loading (nature mode). */
  onNear: (n: number) => void;
  onPhase: (phase: Phase) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  // The player itself, renewed when its sound is stranded (lib/ambient.ts).
  const [player, setPlayer] = useState(0);
  // Keep the clip while it sinks out, after the screen has moved on.
  const [held, setHeld] = useState(job);
  if (job && job !== held) setHeld(job);
  useEffect(() => {
    if (job || !held) return;
    const t = window.setTimeout(() => setHeld(null), NATURE_GONE_MS + 300);
    return () => window.clearTimeout(t);
  }, [job, held]);

  // Load it and seek past its opening; ready once it can play from there.
  useEffect(() => {
    const v = ref.current;
    if (!v || !held) return;
    // Its sound is stranded in a dead context: a fresh player loads it instead.
    if (stranded(v)) {
      setPlayer((p) => p + 1);
      return;
    }
    let seeked = false;
    let told = false;
    const ready = () => {
      if (told || !seeked || v.readyState < 3) return;
      told = true;
      onReady(held.n, held.clip.id);
    };
    const meta = () => {
      v.currentTime = held.from;
    };
    const onSeeked = () => {
      seeked = true;
      ready();
    };
    const fail = () => {
      console.info(
        `[nature] a clip failed at ${Math.round(v.currentTime)}s: error ${v.error?.code}`,
      );
      onFail(held.n);
    };
    v.addEventListener("loadedmetadata", meta);
    v.addEventListener("seeked", onSeeked);
    v.addEventListener("canplaythrough", ready);
    v.addEventListener("canplay", ready);
    v.addEventListener("error", fail);
    v.src = srcOf(held.clip);
    v.load();
    return () => {
      v.removeEventListener("loadedmetadata", meta);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("canplaythrough", ready);
      v.removeEventListener("canplay", ready);
      v.removeEventListener("error", fail);
      v.pause();
      v.removeAttribute("src");
      v.load();
    };
  }, [held, player, onReady, onFail]);

  // Its slot: play, unseen, until a frame is really on the glass. No frame
  // in time, a stall, or the TV leaving the app gives the slot back.
  const [framed, setFramed] = useState<number | null>(null);
  const [ended, setEnded] = useState<number | null>(null);
  const n = held?.n ?? null;
  const until = held?.until;
  useEffect(() => {
    const v = ref.current;
    if (!v || n === null || !on) return;
    let alive = true;
    const give = (why: string, froze = false) => {
      if (!alive) return;
      alive = false;
      window.clearInterval(watch);
      // Read from the TV's log: why a clip was cut short.
      console.info(`[nature] gave up on a clip at ${Math.round(v.currentTime)}s: ${why}`);
      v.pause();
      onFail(n, froze);
    };
    // Until the first frame is on the glass, one deadline; after it, a stall
    // ("waiting" without "playing" again) gets its own.
    let framedYet = false;
    // (Its sound is readied first, which may take a few moments.)
    let stall = window.setTimeout(() => give("no first frame"), STALL_MS + 2 * TICK_MS);
    let spent = 0;
    let since: number | null = null;
    // Frozen: it says it's playing and has what it needs, but its time
    // stands still. If its sound's context has died, it gives way at once
    // (the next clip plays without it); else it's a stall like any other,
    // with the same patience.
    let last = -1;
    let still = 0;
    let checked = false;
    const watch = window.setInterval(() => {
      if (!framedYet || v.paused || v.seeking || v.readyState < 3 || v.currentTime !== last) {
        last = v.currentTime;
        still = performance.now();
        checked = false;
        return;
      }
      const stood = performance.now() - still;
      if (stood >= FROZEN_MS && !checked) {
        checked = true;
        checkAmbient().then((died) => died && give("frozen", true));
      }
      if (stood >= Math.max(STALL_MID_MS - spent, FROZEN_MS)) give("stood still");
    }, 1000);
    const waiting = () => {
      if (!framedYet || since !== null) return;
      since = performance.now();
      window.clearTimeout(stall);
      stall = window.setTimeout(() => give("stalled"), Math.max(STALL_MID_MS - spent, 0));
    };
    const going = () => {
      if (!framedYet) return;
      window.clearTimeout(stall);
      if (since !== null) spent += performance.now() - since;
      since = null;
    };
    // The TV leaving the app pauses the clip at once; it never counts as a
    // failure (the screen takes the turn away while the app is hidden).
    const away = () => {
      if (!document.hidden) return;
      window.clearTimeout(stall);
      v.pause();
      sleepAmbient();
    };
    // A whole clip, played to its end: it sinks, then the screen moves on.
    const end = () => alive && setEnded(n);
    let near = false;
    const time = () => {
      if (until === undefined) return;
      if (!near && until - v.currentTime <= MODE_PRELOAD_S) {
        near = true;
        onNear(n);
      }
      if (v.currentTime >= until) end();
    };
    const first = () => {
      if (!alive) return;
      const done = () => {
        if (!alive) return;
        framedYet = true;
        window.clearTimeout(stall);
        setFramed(n);
      };
      if ("requestVideoFrameCallback" in v) v.requestVideoFrameCallback(done);
      else done();
    };
    v.addEventListener("waiting", waiting);
    v.addEventListener("playing", going);
    v.addEventListener("timeupdate", time);
    v.addEventListener("ended", end);
    document.addEventListener("visibilitychange", away);
    // With sound if the browser allows it (the TV does); else silent, never
    // skipped for it. The sound goes through the ambient graph where there is
    // one (lib/ambient.ts), else the element's own volume.
    v.volume = 0;
    v.muted = false;
    prepareAmbient(v).then((graph) => {
      if (!alive) return;
      // Its sound is held by a dead context: this player can never play again.
      // A fresh player tries the same clip again (it loads anew, and this effect runs again).
      if (stranded(v)) {
        setPlayer((p) => p + 1);
        return;
      }
      window.clearTimeout(stall);
      stall = window.setTimeout(() => give("no first frame"), STALL_MS);
      // Through the graph, the element plays at full and the graph sets the level.
      if (graph) v.volume = 1;
      v.play().then(first, () => {
        v.muted = true;
        v.play().then(first, () => give("wouldn't play"));
      });
    });
    return () => {
      alive = false;
      window.clearTimeout(stall);
      window.clearInterval(watch);
      v.removeEventListener("waiting", waiting);
      v.removeEventListener("playing", going);
      v.removeEventListener("timeupdate", time);
      v.removeEventListener("ended", end);
      document.removeEventListener("visibilitychange", away);
    };
  }, [on, n, until, player, onFail, onNear]);

  // Once a frame is on the glass, the clip surfaces from the paper.
  const live = on && n !== null && framed === n;
  const want = live && ended !== n;

  // Up: it surfaces, then it's full (and the strip may come). Down: the
  // strip sinks first (closing), then the picture (sinking), then it's gone.
  const [phase, setPhase] = useState<Phase>("hidden");
  useEffect(() => {
    const at = (ms: number, f: (p: Phase) => Phase) => window.setTimeout(() => setPhase(f), ms);
    const ts = want
      ? [at(0, () => "surfacing"), at(IN_MS, (p) => (p === "surfacing" ? "full" : p))]
      : [
          at(0, (p) => (p === "hidden" || p === "sinking" ? p : "closing")),
          at(STRIP_OUT_MS, (p) => (p === "closing" ? "sinking" : p)),
          at(NATURE_GONE_MS, (p) => (p === "sinking" ? "hidden" : p)),
        ];
    return () => ts.forEach((t) => window.clearTimeout(t));
  }, [want]);
  useEffect(() => onPhase(phase), [phase, onPhase]);
  const visible = phase === "surfacing" || phase === "full" || phase === "closing";

  // A whole clip that has played out moves on once it has gone.
  useEffect(() => {
    if (ended !== null && ended === n && phase === "hidden") onEnd(ended);
  }, [ended, n, phase, onEnd]);

  // The page is the clip's from its first frame until it has fully gone.
  const busy = live || phase !== "hidden";
  useEffect(() => onBusy(busy), [busy, onBusy]);

  // The sound rises slower than the picture and falls from the moment the
  // strip begins to sink, over as long as the picture takes; then the clip stops.
  const audible = phase === "surfacing" || phase === "full";
  const heard = useRef(sound);
  useEffect(() => {
    const v = ref.current;
    const switched = heard.current !== sound;
    heard.current = sound;
    if (!v) return;
    const graph = ambientOf(v);
    const mix = soundOf(held?.clip.gain, volume, Boolean(graph), sound);
    const to = audible && held ? (graph ? mix.out : mix.volume) : 0;
    const ms = !audible ? NATURE_GONE_MS : switched ? SOUND_SWITCH_MS : SOUND_IN_MS;
    const done = () => {
      if (!audible) setAudible(v, false);
      if (!on || ended === n) v.pause();
    };
    if (audible) setAudible(v, true);
    // Through the graph: the fade runs on the audio clock, on its last gain.
    if (graph) {
      v.volume = 1;
      const set = () => {
        graph.pre.value = mix.pre;
        graph.plain(mix.plain);
        graph.fade(to, ms);
      };
      if (!switched) {
        set();
        const t = window.setTimeout(done, ms);
        return () => window.clearTimeout(t);
      }
      graph.fade(0, DIP_MS);
      const ts = [window.setTimeout(set, DIP_MS), window.setTimeout(done, DIP_MS + ms)];
      return () => ts.forEach((t) => window.clearTimeout(t));
    }
    // Without it: the element's volume, stepped.
    const from = v.volume;
    const t0 = performance.now();
    const t = window.setInterval(() => {
      const k = Math.min((performance.now() - t0) / ms, 1);
      v.volume = from + (to - from) * k;
      if (k < 1) return;
      window.clearInterval(t);
      done();
    }, 100);
    return () => window.clearInterval(t);
  }, [audible, volume, sound, held, on, ended, n, player]);

  return (
    <div
      aria-hidden
      className="nature-window pointer-events-none fixed inset-0"
      data-visible={visible ? "" : undefined}
      style={{
        transition: `opacity ${phase === "surfacing" ? IN_MS : NATURE_OUT_MS}ms ease-in-out`,
      }}
    >
      <video key={player} ref={ref} playsInline preload="auto" disablePictureInPicture />
      {/* A soft darkening at the head of the picture, so the notes read over snow or sky. */}
      <div className="nature-scrim" />
      {/* And a fainter one at the foot, under where the clip was filmed. */}
      {held?.clip.place ? <div className="nature-scrim nature-scrim-foot" /> : null}
    </div>
  );
}
