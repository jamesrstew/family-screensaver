"use client";

import {
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useCover } from "@/components/cover";
import { Ink, InkStage } from "@/components/Ink";
import { playingIn } from "@/lib/ski";
import type { Ski } from "@/lib/types";

/*
 * The home mountain's cameras (DOCTRINE §2), turns of the morning slide: one
 * camera live, then the stills from all of them together, for the whole
 * mountain's conditions at a glance. Photographs, so in their own colors.
 * Each turn opens on the report, and the cameras take the page only once
 * they've come: one that doesn't come leaves the report be, and nothing on
 * the page goes blank or cuts.
 */

/** The content box, in rem (DOCTRINE §11), and the room between stills. */
const BOX = { w: 109, h: 61.25 };
const GAP = 1;
/** The live picture's frame, in rem, under the title. */
const FRAME_H = 52.8;
/** How much of the stream is cropped: its top, where the camera burns in its stamp and the player its title; its foot, where the player keeps its links. */
const CROP_TOP = 0.15;
const CROP_FOOT = 0.06;
/** How long the stream plays unseen first, while the player's own icons fade from it. */
const REVEAL_MS = 3000;
/** The stream's coming and going, by opacity, in step with the ink around it: the report sinks, the paper rests, the stream comes. */
const SINK_MS = 2400;
const REST_MS = 800;
const FADE_MS = 2400;
/** The stills show once all have come, or by then with those that have. */
const STILLS_MS = 4000;
const noop = () => () => {};

/** The page's own name and a word under it, as the mountain's other pages set them. */
function Title({ name, line }: { name: string; line: string }) {
  return (
    <>
      <p className="text-[3rem] leading-none whitespace-nowrap text-ink italic">{name}</p>
      <p className="mt-[1rem] text-[2.5rem] leading-none text-ink-soft">{line}</p>
    </>
  );
}

/**
 * One camera, live and muted: the resort's stream, with none of the player's
 * buttons or names (its top cropped away, and nothing to press). It loads
 * unseen behind the report and takes the page once it plays; if it ends or
 * breaks, the report comes back. It plays only while its turn is up.
 */
export function Live({ ski, fallback }: { ski: Ski; fallback: ReactNode }) {
  const id = ski.cam;
  const frame = useRef<HTMLIFrameElement>(null);
  const [live, setLive] = useState(false);
  const leaving = useContext(InkStage);
  const seen = live && !leaving;
  useCover(live);
  // The page's own address, which the player wants (known only on the TV, not the server).
  const origin = useSyncExternalStore(
    noop,
    () => window.location.origin,
    () => null,
  );
  const src =
    id && origin
      ? `https://www.youtube-nocookie.com/embed/${id}?${new URLSearchParams({
          autoplay: "1",
          mute: "1",
          controls: "0",
          disablekb: "1",
          fs: "0",
          iv_load_policy: "3",
          rel: "0",
          playsinline: "1",
          enablejsapi: "1",
          origin,
        })}`
      : null;

  useEffect(() => {
    if (!src) return;
    // Ask the player to say how it's doing, until it does.
    const say = (m: object) =>
      frame.current?.contentWindow?.postMessage(
        JSON.stringify({ ...m, id: 1, channel: "widget" }),
        "*",
      );
    const ask = window.setInterval(() => {
      say({ event: "listening" });
      say({ event: "command", func: "addEventListener", args: ["onStateChange"] });
    }, 500);
    let reveal = 0;
    const heard = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const playing = playingIn(e.data);
      if (playing === null) return;
      window.clearInterval(ask);
      window.clearTimeout(reveal);
      if (playing) reveal = window.setTimeout(() => setLive(true), REVEAL_MS);
      else setLive(false);
    };
    window.addEventListener("message", heard);
    return () => {
      window.clearInterval(ask);
      window.clearTimeout(reveal);
      window.removeEventListener("message", heard);
    };
  }, [src]);

  if (!id) return <>{fallback}</>;
  // The stream's frame, larger than the window onto it: its top and foot cropped, its sides a hair.
  const h = FRAME_H / (1 - CROP_TOP - CROP_FOOT);
  const w = (h * 16) / 9;
  return (
    <div className="relative h-full w-full">
      <Ink
        order={0}
        mode="seep"
        k={live ? "live" : "report"}
        plain
        sheet
        className="absolute inset-0"
      >
        {live ? <Title name={ski.name} line="Live" /> : fallback}
      </Ink>
      <div className="absolute inset-x-0 bottom-0" style={{ height: `${FRAME_H}rem` }}>
        {/* The frame's rule, inked with the page. */}
        <Ink
          order={1}
          mode="develop"
          k={live ? "live" : "waiting"}
          rest={REST_MS}
          sheet
          className="h-full w-full"
        >
          <div
            className="h-full w-full border border-ink-faint"
            style={{ opacity: live ? 1 : 0 }}
          />
        </Ink>
        {/*
          The stream itself, outside the ink: a stream is drawn apart from the
          page, past any filter over it. It loads unseen, the same frame
          throughout (so it never reloads), comes up by opacity alone once
          the report has sunk, and goes as the page does.
        */}
        <div
          className="absolute inset-px overflow-hidden"
          style={{
            opacity: seen ? 1 : 0,
            transition: seen
              ? `opacity ${FADE_MS}ms ease-in-out ${SINK_MS + REST_MS}ms`
              : `opacity ${SINK_MS}ms ease-in-out`,
          }}
        >
          {src ? (
            <iframe
              ref={frame}
              src={src}
              title=""
              tabIndex={-1}
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              className="pointer-events-none absolute border-0"
              style={{
                width: `${w}rem`,
                height: `${h}rem`,
                left: `${(BOX.w - w) / 2}rem`,
                bottom: `${-h * CROP_FOOT}rem`,
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * All the cameras' stills at once, filling the sheet: asked afresh each
 * visit, loaded behind the report, and shown together once they've come (or
 * in a few seconds, with those that have), each with the stamp its camera
 * burns in, which says where and when.
 */
export function Stills({ ski, fallback }: { ski: Ski; fallback: ReactNode }) {
  const key = (ski.stills ?? []).join(",");
  const [shots, setShots] = useState<string[] | null>(null);
  useCover(Boolean(shots));

  useEffect(() => {
    if (!key) return;
    // The minute they're asked, so no cache along the way hands back old ones.
    const t = Math.floor(Date.now() / 60_000);
    const want = key.split(",").map((u) => `${u}${u.includes("?") ? "&" : "?"}t=${t}`);
    const ok = want.map(() => false);
    let left = want.length;
    let done = false;
    let late = false;
    // Show those that have come, if any have; with none yet, wait on.
    const show = () => {
      if (done || !ok.some(Boolean)) return;
      done = true;
      setShots(want.filter((_, i) => ok[i]));
    };
    const wait = window.setTimeout(() => {
      late = true;
      show();
    }, STILLS_MS);
    const settle = () => {
      left--;
      if (left === 0 || late) show();
    };
    const imgs = want.map((src, i) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        ok[i] = true;
        settle();
      };
      img.onerror = settle;
      img.src = src;
      return img;
    });
    return () => {
      done = true;
      window.clearTimeout(wait);
      for (const img of imgs) img.onload = img.onerror = null;
    };
  }, [key]);

  if (!key) return <>{fallback}</>;
  const n = shots?.length ?? 0;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  // Each still as large as the sheet allows, at the cameras' 16:9.
  const w = Math.min(
    (BOX.w - GAP * (cols - 1)) / cols,
    ((BOX.h - GAP * (rows - 1)) / rows) * (16 / 9),
  );
  const h = (w * 9) / 16;
  return (
    <Ink
      order={0}
      mode="develop"
      k={shots ? "stills" : "report"}
      plain
      sheet
      className="flex h-full w-full items-center justify-center"
    >
      {shots ? (
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${cols}, ${w}rem)`,
            gridAutoRows: `${h}rem`,
            gap: `${GAP}rem`,
          }}
        >
          {shots.map((src) => (
            <div key={src} className="overflow-hidden border border-ink-faint">
              {/* eslint-disable-next-line @next/next/no-img-element -- live stills, not assets to optimize */}
              <img src={src} alt="" decoding="async" className="block h-full w-full object-cover" />
            </div>
          ))}
        </div>
      ) : (
        <div className="h-full w-full">{fallback}</div>
      )}
    </Ink>
  );
}
