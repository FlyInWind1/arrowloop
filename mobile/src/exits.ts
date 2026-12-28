import type { SystemLine } from "./api";
import type { T } from "./i18n";

/**
 * One time the app's process ended, as Android 11 and later record it in
 * ApplicationExitInfo. The native module keeps the newest few, so a trace
 * survives Android pruning its own history.
 */
export interface Exit {
  /** Milliseconds since 1970. */
  at: number;
  pid: number;
  /** One of ApplicationExitInfo's REASON_ constants. */
  reason: number;
  /** The exit code, or the signal for a native crash or a kill. */
  status: number;
  /** RunningAppProcessInfo's importance at the end. */
  importance: number;
  description: string;
  process: string;
  /** Kilobytes, or 0 where Android measured nothing. */
  pss: number;
  rss: number;
  /** The head of the thread dump Android took for an app that stopped responding. */
  trace: string;
}

export type ExitKind = "crash" | "anr" | "lowMemory" | "excessive" | "user" | "update" | "self" | "system" | "unknown";

/** ApplicationExitInfo's REASON_ constants in order, by Android's own name and the words the card uses. */
const REASONS: { name: string; kind: ExitKind }[] = [
  { name: "unknown", kind: "unknown" },
  { name: "exit_self", kind: "self" },
  { name: "signaled", kind: "system" },
  { name: "low_memory", kind: "lowMemory" },
  { name: "crash", kind: "crash" },
  { name: "crash_native", kind: "crash" },
  { name: "anr", kind: "anr" },
  { name: "initialization_failure", kind: "system" },
  { name: "permission_change", kind: "system" },
  { name: "excessive_resource_usage", kind: "excessive" },
  { name: "user_requested", kind: "user" },
  { name: "user_stopped", kind: "user" },
  { name: "dependency_died", kind: "system" },
  { name: "other", kind: "system" },
  { name: "freezer", kind: "system" },
  { name: "package_state_change", kind: "system" },
  { name: "package_updated", kind: "update" },
];

/** RunningAppProcessInfo's IMPORTANCE_ constants by Android's own name. */
const IMPORTANCE: Record<number, string> = {
  100: "foreground",
  125: "foreground_service",
  200: "visible",
  230: "perceptible",
  300: "service",
  325: "top_sleeping",
  350: "cant_save_state",
  400: "cached",
  1000: "gone",
};

export function exitKind(reason: number): ExitKind {
  return REASONS[reason]?.kind ?? "unknown";
}

export function exitSentence(exit: Exit, t: T): string {
  return t(`systemLog.exit.${exitKind(exit.reason)}`);
}

export type Standing = "front" | "screenOff" | "service" | "background";

/**
 * What the app was doing when it ended. On top with the screen off is the
 * case a long run at night ends in, so it gets words of its own.
 */
export function standing(importance: number): Standing {
  if (importance === 100 || importance === 200) return "front";
  if (importance === 325) return "screenOff";
  if (importance === 125) return "service";
  return "background";
}

export function standingSentence(exit: Exit, t: T): string {
  return t(`systemLog.while.${standing(exit.importance)}`);
}

function utc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ") + " UTC";
}

/** One exit in Android's terms, for a developer reading a report. */
export function exitLine(exit: Exit): string {
  const reason = REASONS[exit.reason]?.name ?? `reason ${exit.reason}`;
  const importance = IMPORTANCE[exit.importance] ?? `importance ${exit.importance}`;
  const status = exit.status !== 0 ? `, status ${exit.status}` : "";
  return `${utc(exit.at)}  ${reason}, ${importance}${status}`;
}

const indented = (text: string) =>
  text
    .trimEnd()
    .split("\n")
    .map((line) => `  ${line}`);

export interface LogParts {
  /** The app, its version and Android's, above everything else. */
  head: string;
  exits: Exit[];
  system: SystemLine[];
  engine: string;
  engineBefore: string;
}

/**
 * The parts with secrets and names taken out of their logs, which only the
 * engine can do, since it knows the jobs and the group.
 */
export async function scrubbed(parts: LogParts, scrub: (texts: string[]) => Promise<string[]>): Promise<LogParts> {
  try {
    const texts = await scrub([parts.engine, parts.engineBefore, ...parts.system.map((line) => line.Text)]);
    const [engine = "", engineBefore = ""] = texts;
    return { ...parts, engine, engineBefore, system: parts.system.map((line, i) => ({ ...line, Text: texts[i + 2] ?? "" })) };
  } catch {
    return { ...parts, engine: "(left out, as the engine did not answer to take the secrets out)", engineBefore: "", system: [] };
  }
}

/**
 * Everything the system log card knows, as one text to copy or share. It
 * stays in English like the bug report, since it is read by whoever answers
 * the issue. Only the newest trace goes in, as each runs to many kilobytes
 * and Android's share sheet has a limit.
 */
export function logText(parts: LogParts): string {
  const blocks: string[][] = [];
  if (parts.head) blocks.push([parts.head]);
  if (parts.exits.length > 0) {
    const traced = parts.exits.find((exit) => exit.trace);
    blocks.push([
      "Exits, newest first",
      ...parts.exits.flatMap((exit) => {
        const memory = exit.pss > 0 ? `, pss ${exit.pss} KB, rss ${exit.rss} KB` : "";
        return [
          exitLine(exit),
          `  process ${exit.process}, pid ${exit.pid}${memory}`,
          ...(exit.description.trim() ? indented(exit.description) : []),
          ...(exit === traced ? indented(exit.trace) : []),
        ];
      }),
    ]);
  }
  if (parts.system.length > 0) {
    blocks.push([
      "System log",
      ...parts.system.map((line) => `${line.At}  ${line.Source}${line.Count > 1 ? ` ${line.Count}×` : ""}  ${line.Text}`),
    ]);
  }
  blocks.push(["Engine log", parts.engine.trimEnd() || "(empty)"]);
  if (parts.engineBefore.trim()) blocks.push(["Engine log, the start before", parts.engineBefore.trimEnd()]);
  return blocks.map((block) => block.join("\n")).join("\n\n");
}
