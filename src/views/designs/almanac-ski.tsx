import { useState } from "react";
import { Ink } from "@/components/Ink";
import { weatherFirst } from "@/lib/carousel";
import { GUSTY, inches, leafAt, mountainTurn, reportToday, skiLine, windWords } from "@/lib/ski";
import { addDays, clock, dayKey, weekdayOf } from "@/lib/time";
import type { Ski, SkiDay } from "@/lib/types";
import { Engraving } from "../Engraving";
import type { ViewProps } from "../parts";
import { Live, Stills } from "./almanac-cam";
import { Lifts } from "./almanac-lifts";
import { Labels, Sentence, gridOf, headline, nb, type Column } from "./almanac-weather";
import { fitType } from "./fit";

/*
 * The home mountain (DOCTRINE §2), in ski season. Until noon, the morning's
 * question: what fell, what the staff say of it (a leaf at a time, never a
 * scroll: one per visit on home, every half minute when asked), how it is
 * up top, what's
 * coming. From noon, only what's coming: the next five ski days, set as the
 * weather's week is.
 *
 * A ski day's snow is what falls from 4 p.m. the day before (lib/ski.ts):
 * tonight's storm is tomorrow's powder.
 */

const DAYS = 5;
/** The report's room, and its type: a sentence or two, read from the couch. */
const REPORT_BOX = { w: 67, h: 24.5 };
const REPORT_TYPE = { max: 3.4, min: 2.6 };
/** Snow worth the one accent: a powder day. */
const POWDER = 6;

type Accent = "hold" | "new" | { date: string } | null;

/** The page's one accent: a hold first, else its biggest snow if it's a powder day. */
function accentOf(ski: Ski, fresh: boolean, days: SkiDay[]): Accent {
  if (ski.report?.hold || (ski.summit?.hi ?? 0) >= GUSTY) return "hold";
  const candidates: { a: Accent; n: number }[] = [
    ...(fresh && ski.report?.new24 != null ? [{ a: "new" as const, n: ski.report.new24 }] : []),
    ...days.map((d) => ({ a: { date: d.date }, n: Math.round(d.snow) })),
  ];
  const top = candidates.reduce<{ a: Accent; n: number } | null>(
    (best, c) => (c.n > (best?.n ?? -1) ? c : best),
    null,
  );
  return top && top.n >= POWDER ? top.a : null;
}

const labelOf = (k: string, today: string) =>
  k === today ? "Today" : k === addDays(today, 1) ? "Tomorrow" : weekdayOf(k);

/** The ski days' labels, the weekend's darker; its rule only where the row has none of its own. */
const columns = (days: SkiDay[], today: string, rule = true): Column[] =>
  days.map((d) => {
    const wd = new Date(`${d.date}T12:00:00Z`).getUTCDay();
    const weekend = wd === 0 || wd === 6;
    return { key: d.date, label: labelOf(d.date, today), rule: rule && weekend, strong: weekend };
  });

/** Under a day's snow: rain if it reaches the mountain, else gusts that hold lifts, else the high. */
function noteOf(d: SkiDay): { text: string; loud: boolean } {
  if (d.rain === "all") return { text: "Rain", loud: false };
  if (typeof d.rain === "number")
    return { text: `Rain below ${d.rain.toLocaleString("en-US")} ft`, loud: false };
  if (d.gust >= GUSTY) return { text: `Gusts ${d.gust} mph`, loud: true };
  return { text: `High ${d.high}°`, loud: false };
}

export function Mountain({ snapshot, now, slide, since = 0 }: ViewProps & { since?: number }) {
  const ski = snapshot.ski;
  // Decided as the slide begins (each mounts fresh), so it never turns mid-slot:
  // at noon, or when the lifts or cameras come or go.
  const [{ turn, morning }] = useState(() => ({
    turn: mountainTurn(slide, ski, now, snapshot.timeZone),
    morning: weatherFirst(now.getTime(), snapshot.timeZone),
  }));
  if (!ski) return null;
  // On home, mornings, the visits take turns (report, lifts, cameras); the report turns a leaf each round.
  if (turn?.turn === "lifts") return <Lifts ski={ski} now={now} tz={snapshot.timeZone} />;
  if (!morning) return <Afternoon ski={ski} now={now} tz={snapshot.timeZone} />;
  const report = (
    <Morning ski={ski} now={now} tz={snapshot.timeZone} leafOf={{ visit: turn?.round, since }} />
  );
  if (turn?.turn === "cam") return <Live ski={ski} fallback={report} />;
  if (turn?.turn === "stills") return <Stills ski={ski} fallback={report} />;
  return report;
}

/** From noon: the next five ski days, from tomorrow, as the weather's week. */
function Afternoon({ ski, now, tz }: { ski: Ski; now: Date; tz: string }) {
  const today = dayKey(now, tz);
  const days = (ski.days ?? []).filter((d) => d.date > today).slice(0, DAYS);
  if (!days.length) {
    return (
      <div className="flex h-full flex-col">
        <Sentence
          lens="sky"
          caption={ski.name}
          line="The mountain's forecast hasn't come in yet."
        />
      </div>
    );
  }
  const accent = accentOf({ ...ski, report: null }, false, days);
  // A hold in the afternoon is the wind to come: the first day gusty enough.
  const gusty = days.find((d) => noteOf(d).loud)?.date;
  return (
    <div className="flex h-full flex-col">
      <Sentence lens="sky" caption={ski.name} line={skiLine(days, today)} />
      <div className="pb-[3rem]">
        <Labels cols={columns(days, today)} />
        <Ink order={2} mode="seep" plain className="relative h-[26.4rem]">
          <div className="grid" style={gridOf(days.length)}>
            {days.map((d) => {
              const note = noteOf(d);
              const loud = typeof accent === "object" && accent?.date === d.date;
              return (
                <div key={d.date} className="flex flex-col items-center text-center">
                  <Engraving
                    code={d.code}
                    isDay
                    date={now}
                    className="fine-ink my-[0.8rem] size-[12rem] text-ink"
                  />
                  <p
                    className={`h-[5rem] text-[5rem] leading-none ${loud ? "text-accent" : "text-ink"}`}
                  >
                    {inches(d.snow)}
                  </p>
                  <p
                    className={`mt-[0.8rem] text-[3rem] leading-none ${accent === "hold" && d.date === gusty ? "text-accent" : "text-ink-soft"}`}
                  >
                    {note.text}
                  </p>
                </div>
              );
            })}
          </div>
        </Ink>
      </div>
    </div>
  );
}

/** Until noon: the snow, the staff's words, the mountain now, and the days ahead. */
function Morning({
  ski,
  now,
  tz,
  leafOf,
}: {
  ski: Ski;
  now: Date;
  tz: string;
  /** The home slide's visit, or when the page was asked for. */
  leafOf: { visit?: number; since: number };
}) {
  const today = dayKey(now, tz);
  const r = ski.report;
  const fresh = reportToday(r, today, tz);
  const days = (ski.days ?? []).filter((d) => d.date >= today).slice(0, DAYS);
  const accent = accentOf(ski, fresh, days);
  // A storm's two days, when they're the story.
  const storm = fresh && r?.new48 != null && r.new48 >= 8 && r.new48 >= 2 * (r.new24 ?? 0);
  // The staff's words, a leaf at a time, turning in ink, never scrolling
  // (DOCTRINE §3); else the days ahead in a sentence.
  const leaves = fresh ? (r?.leaves ?? (r?.excerpt ? [r.excerpt] : [])) : [];
  const leaf = leaves.length
    ? leaves[leafAt(leaves.length, { ...leafOf, now: now.getTime() })]
    : "";
  const words = leaf || (days.length ? skiLine(days, today) : "");
  // Every leaf in one size, the one the hardest leaf to fit allows, so the type holds still.
  const fit = leaves
    .map((l) => fitType(nb(l), REPORT_BOX, REPORT_TYPE))
    .reduce<{ size: number; lh: number } | null>((a, b) => (!a || b.size < a.size ? b : a), null);

  return (
    <div className="flex h-full flex-col">
      <Ink order={0} mode="seep" className="flex items-baseline justify-between">
        <p className="text-[3rem] leading-none whitespace-nowrap text-ink italic">{ski.name}</p>
        {fresh && r ? (
          <p className="text-[1.85rem] leading-none text-ink-faint">
            {r.author ? `${r.author}’s report, ` : "The report, "}
            {clock(new Date(r.at), tz)}
          </p>
        ) : null}
      </Ink>

      <div className="mt-[2.5rem] flex h-[31rem] gap-[6.5rem]">
        <div className="w-[34.5rem] shrink-0">
          {fresh && r?.new24 != null ? (
            <Ink order={1} mode="blots">
              <p className="text-[2.5rem] leading-none text-ink-faint italic">New snow</p>
              <p
                className={`mt-[0.4rem] text-[11rem] leading-none ${accent === "new" ? "text-accent" : "text-ink"}`}
              >
                {r.new24}
                <span className="text-[5.5rem] text-ink-soft">″</span>
              </p>
              <p className="text-[2.5rem] leading-none text-ink-soft">
                {storm ? `24 hours; ${r.new48}″ in two days` : "24 hours"}
              </p>
            </Ink>
          ) : null}
          {r?.base != null ? (
            <Ink order={2} mode="seep" className={fresh && r.new24 != null ? "mt-[1.4rem]" : ""}>
              <p className="text-[2.5rem] leading-none text-ink-faint italic">Base</p>
              <p
                className={`mt-[0.4rem] leading-none text-ink ${fresh && r.new24 != null ? "text-[5.5rem]" : "text-[11rem]"}`}
              >
                {r.base}
                <span className="text-[0.5em] text-ink-soft">″</span>
              </p>
              {r.week != null || r.season != null ? (
                <>
                  <div className="mt-[1.2rem] h-px w-[30rem] bg-rule" />
                  <p className="mt-[1rem] text-[2.5rem] leading-none text-ink-soft">
                    {[
                      r.week != null ? `7 days ${r.week}″` : "",
                      r.season != null ? `Season ${r.season}″` : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  </p>
                </>
              ) : null}
            </Ink>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {words ? (
            <Ink order={3} mode="write" k={words} className="flex-1">
              <p
                className="text-pretty text-ink"
                style={
                  leaf && fit
                    ? { fontSize: `${fit.size}rem`, lineHeight: fit.lh }
                    : headline(words, 67, 24.5)
                }
              >
                {nb(words)}
              </p>
            </Ink>
          ) : (
            <div className="flex-1" />
          )}
          {ski.summit || ski.base ? (
            <Ink order={4} mode="seep" className="flex items-center gap-[1.6rem]">
              {ski.code != null ? (
                <Engraving
                  code={ski.code}
                  isDay={ski.isDay}
                  date={now}
                  className="fine-ink size-[4.5rem] shrink-0 text-ink-soft"
                />
              ) : null}
              <p className="text-[2.6rem] leading-tight text-ink-soft">
                {ski.summit ? (
                  <>
                    Summit {ski.summit.temp}°,{" "}
                    <span className={accent === "hold" ? "text-accent" : undefined}>
                      {windWords(ski.summit)}
                    </span>
                    .{" "}
                  </>
                ) : null}
                {ski.base ? `Base ${ski.base.temp}°, ${windWords(ski.base)}.` : null}
              </p>
            </Ink>
          ) : null}
        </div>
      </div>

      {days.length ? (
        <div className="mt-auto">
          <div className="mb-[3.6rem] h-px w-full bg-rule" />
          <Labels cols={columns(days, today, false)} />
          <Ink order={6} mode="seep" plain>
            <div className="grid" style={gridOf(days.length)}>
              {days.map((d) => {
                const note = noteOf(d);
                const loud = typeof accent === "object" && accent?.date === d.date;
                return (
                  <div key={d.date} className="flex flex-col items-center text-center">
                    <Engraving
                      code={d.code}
                      isDay
                      date={now}
                      className="fine-ink my-[0.4rem] size-[6.5rem] text-ink"
                    />
                    <p
                      className={`h-[4.2rem] text-[4.2rem] leading-none ${loud ? "text-accent" : "text-ink"}`}
                    >
                      {inches(d.snow)}
                    </p>
                    <p className="mt-[0.4rem] text-[2.5rem] leading-none whitespace-nowrap text-ink-soft">
                      {note.text}
                    </p>
                  </div>
                );
              })}
            </div>
          </Ink>
        </div>
      ) : null}
    </div>
  );
}
