import { useCallback, useEffect, useRef, useState } from "react";
import { percent, shareOf } from "../../web/src/lib/progressShare";
import { own } from "../../web/src/lib/own";
import { stepKey } from "../../web/src/lib/runStep";
import { speed as perSecond } from "../../web/src/lib/speed";
import { api, type Job, type Moving, type RunEvent } from "./api";
import { caughtUp } from "./caughtUp";
import { useT, type T } from "./i18n";
import { sidePair } from "./sides";
import { stillGoing } from "./stillGoing";
import { Caption, Meter, Mono } from "./ui";
import { useEngineStream } from "./useEngine";

/** How often stream updates reach the screen, in milliseconds. */
const DRAW_MS = 120;

/** How many finished files a run keeps, as many as the overview names at once. */
export const STEPS_KEPT = 3;

/**
 * The kinds of finished work that name a file a person would look for, as
 * opposed to a folder made or a file found already the same. `delete` is an
 * older engine's word for `trash`.
 */
export const FILE_WORK = ["copy", "move", "trash", "delete", "conflict"];

/** A file a run has just finished with, as the engine reported the step. */
export interface Step {
  kind: string;
  path: string;
  side?: string;
  note?: string;
  /** When the screen heard of it, to put the files of several runs in order. */
  at: number;
}

export interface Progress {
  done: number;
  total: number;
  stage?: RunEvent["stage"];
  /** The kind of the last step, which the line over the bar names. */
  kind?: string;
  side?: string;
  guess?: boolean;
  /** The file a comparison is on, which may be one read to its end for a checksum. */
  comparing?: string;
  /** Bytes a second, read from rclone's accounting; zero while nothing moves. */
  speed: number;
  /** The engine's own share of the run, with the bytes across in files in transfer. */
  share?: number;
  /** The files in transfer, as many as rclone moves at once. */
  moving: Moving[];
  /** Files a second, sent instead of the rows when files are too many to name. */
  rate: number;
  /**
   * Heard first from a transfer frame. A screen opened after the run's counts
   * went by gets none until the next file is done, which for one large file is
   * the end of the run.
   */
  joined?: boolean;
  /** The files the run finished last, newest first. */
  steps: Step[];
}

/**
 * How far each running job has got, from the event stream. Events collect in a
 * ref and reach state at most every DRAW_MS: a run over many small files sends
 * more than a hundred a second, and a render per event would leave the bars no
 * time to animate.
 */
export function useRunProgress(): Record<string, Progress> {
  const [shown, setShown] = useState<Record<string, Progress>>({});
  const heard = useRef<Record<string, Progress>>({});
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draw = useCallback(() => {
    pending.current = null;
    setShown({ ...heard.current });
  }, []);

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );

  useEngineStream(true, (event) => {
    const was = own(heard.current, event.job);
    if (event.phase === "moving") {
      // The engine omits an empty list (internal/daemon/runner.go).
      const moving = { speed: event.speed ?? 0, moving: event.moving ?? [], rate: event.rate ?? 0, share: event.share };
      heard.current[event.job] = was ? { ...was, ...moving } : { done: 0, total: 0, joined: true, steps: [], ...moving };
    } else if (event.phase === "progress") {
      heard.current[event.job] = {
        done: event.done ?? 0,
        total: event.total ?? 0,
        stage: event.stage,
        kind: event.kind,
        side: event.side,
        guess: event.guess,
        comparing: event.stage === "compare" ? event.path : undefined,
        share: event.share,
        speed: was?.speed ?? 0,
        moving: was?.moving ?? [],
        rate: was?.rate ?? 0,
        steps: stepped(was?.steps ?? [], event),
      };
    } else if (event.phase === "finished") {
      delete heard.current[event.job];
    } else {
      return;
    }
    if (!pending.current) pending.current = setTimeout(draw, DRAW_MS);
  }, () => {
    // The stream rests while the app is away, and a run that ended meanwhile
    // sent its "finished" to nobody. A run still going takes the engine's
    // counts, since during one long transfer the next count comes only when
    // the file is done.
    Promise.all([api.jobs(), api.working()]).then(
      ([jobs, working]) => {
        const going = stillGoing(heard.current, jobs.filter((j) => j.running).map((j) => j.name));
        heard.current = caughtUp(going, working);
        if (!pending.current) pending.current = setTimeout(draw, DRAW_MS);
      },
      () => {},
    );
  });

  return shown;
}

/** The run's last files with this event's file in front, when it names one. */
function stepped(steps: Step[], event: RunEvent): Step[] {
  if (!event.path || !event.kind || !FILE_WORK.includes(event.kind)) return steps;
  const step = { kind: event.kind, path: event.path, side: event.side, note: event.note, at: Date.now() };
  return [step, ...steps].slice(0, STEPS_KEPT);
}

/**
 * A running job's bar with a line over it that says what the count counts: a
 * side being read, the comparison, or the step the run last finished. Before
 * the first progress frame the run is reading both sides, or waiting for
 * another job's run to finish, and one line says which.
 */
export function RunProgress({ job, at, hue }: { job: Job; at?: Progress; hue?: string }) {
  const { t, lang, speedUnit } = useT();
  if (!at) return <Caption>{t(job.queued ? "progress.queued" : "progress.opening")}</Caption>;
  if (at.joined) return at.speed > 0 ? <Caption>{perSecond(at.speed, lang, speedUnit)}</Caption> : null;
  const line = counted(at, t, lang);
  return (
    <>
      <Caption>{at.stage ? stageLine(at.stage, at.side, job, t) : t(stepKey(at.kind, at.speed > 0))}</Caption>
      {at.comparing ? <Mono lines={1}>{at.comparing}</Mono> : null}
      <Meter done={(shareOf(at) ?? 0) * at.total} total={at.total} hue={hue} />
      <Caption>{at.speed > 0 ? `${line} · ${perSecond(at.speed, lang, speedUnit)}` : line}</Caption>
    </>
  );
}

/**
 * How far a run has got, in words and as a share. A listing measured against
 * the last run reads "of about", and one with nothing to measure against only
 * counts.
 */
function counted(at: Progress, t: T, lang: string): string {
  const format = new Intl.NumberFormat(lang);
  const done = format.format(at.done);
  const total = format.format(at.total);
  const share = shareOf(at);
  if (share === null) return at.stage ? t("progress.found", { done }) : t("progress.starting");
  const counts = at.guess ? t("progress.about", { done, total }) : t("progress.of", { done, total });
  return `${counts} · ${percent(share, lang)}`;
}

/**
 * The line that names a stage of reading a job. The web says which side by
 * left and right; here the side goes by its name.
 */
function stageLine(stage: NonNullable<RunEvent["stage"]>, side: string | undefined, job: Job, t: T): string {
  if (stage === "compare") return t("progress.compare");
  const place = sidePair(job.left, job.right, t)[side === "right" ? 1 : 0];
  return t("progress.listPlace", { place });
}
