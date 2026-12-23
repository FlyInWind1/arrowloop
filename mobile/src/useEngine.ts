import { useNavigation } from "@react-navigation/native";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { api, events, type RunEvent, type StartSecret } from "./api";
import { engine } from "./engine";
import type { TranslationKey } from "./i18n";
import { whileInFront, type Front } from "./inFront";
import { follow } from "./readAgain";

export type EngineState = "starting" | "ready" | "trouble" | "locked";

/**
 * How long to wait for the engine to answer after starting it. A deadline
 * rather than an attempt count, since each attempt carries its own timeout;
 * a cold start pages in a 79 MB binary.
 */
const WAIT_MS = 60_000;

const HEAD_LINES = 8;

/**
 * Cuts the log to its first lines plus the last one. A Go crash writes its
 * reason first and then hundreds of lines of goroutines and registers.
 */
function readable(text: string): string {
  const lines = text.split("\n").filter((l) => l.length > 0);
  if (lines.length === 0) return "(the log is empty: the engine wrote nothing at all)";
  if (lines.length <= HEAD_LINES + 1) return lines.join("\n");
  return [...lines.slice(0, HEAD_LINES), "…", lines[lines.length - 1]].join("\n");
}

/**
 * Starts the engine and reports when it answers; screens fetch nothing before
 * that. `reason` is the sentence for an engine in trouble. The app translates
 * it, since a start that depended on the language would run again when somebody
 * picks another one and close every open page.
 */
export function useEngine() {
  const [state, setState] = useState<EngineState>("starting");
  const [reason, setReason] = useState<TranslationKey | null>(null);
  const [log, setLog] = useState("");
  const [waitsFor, setWaitsFor] = useState<StartSecret>("key");

  // An engine whose settings nobody opened yet answers too, and asks for the
  // password in place of its screens.
  const answered = useCallback(async () => {
    const what = await api.waitsFor();
    if (what) setWaitsFor(what);
    setState(what ? "locked" : "ready");
  }, []);

  // Keeps asking after the deadline, so a busy engine clears the trouble
  // screen on its own once it answers.
  const keepKnocking = useCallback(() => {
    let stopped = false;
    const knock = async () => {
      while (!stopped) {
        await new Promise((r) => setTimeout(r, 3000));
        if (stopped) return;
        if (await api.alive()) {
          await answered();
          return;
        }
      }
    };
    void knock();
    return () => {
      stopped = true;
    };
  }, [answered]);

  const wait = useCallback(async (keepScreens = false) => {
    if (!keepScreens) setState("starting");
    const until = Date.now() + WAIT_MS;
    let asked = 0;
    while (Date.now() < until) {
      asked += 1;
      if (await api.alive()) {
        await answered();
        return;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    console.log(`[arrowloop] gave up after ${asked} attempts in ${Date.now() - (until - WAIT_MS)}ms`);
    // An empty log means either a dead or a busy engine; only the process can
    // tell which.
    const [text, alive] = await Promise.all([engine.log(), engine.alive()]);
    setReason(alive ? "phone.engineBusy" : "phone.engineGone");
    setLog(readable(text));
    setState("trouble");
    if (alive) keepKnocking();
  }, [answered, keepKnocking]);

  // Starting an engine that runs already does nothing, so the button on the
  // trouble screen can call this too.
  const start = useCallback(() => {
    // The deadline starts now rather than when start() resolves, since that
    // native call can hang; its result matters only when it fails.
    void wait();
    engine.start().catch((e: Error) => setLog((old) => `${e.message}\n\n${old}`));
  }, [wait]);

  useEffect(() => {
    if (!engine.available) {
      setReason("phone.engineNoModule");
      setState("trouble");
      return;
    }
    start();
  }, [start]);

  // Android may have reclaimed the service while the app was in the background.
  // The screens stay up meanwhile: coming back from the folder picker finds
  // the engine restarting for the new folder, and the waiting screen would
  // throw away the navigation and land on the overview.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active" && state === "ready") {
        api.alive().then((up) => {
          if (!up) engine.start().then(() => wait(true), () => setState("trouble"));
        });
      }
    });
    return () => sub.remove();
  }, [state, wait]);

  return { state, reason, log, waitsFor, answered, retry: start };
}

/** The events after which a list of jobs can show something else. */
const LIST_PHASES = ["started", "finished", "anomaly"];

/**
 * Calls onEvent when a run starts or ends or a note comes, at most once a
 * second, and whenever the stream connects, coming back to the front included.
 * A run sends an event per file, and reading a whole list on each stalls the
 * phone.
 */
export function useEngineEvents(ready: boolean, onEvent: () => void) {
  const latest = useRef(onEvent);
  latest.current = onEvent;

  useEffect(() => {
    if (!ready) return;
    return follow({ stream: streamEngine }, () => latest.current(), LIST_PHASES);
  }, [ready]);
}

/**
 * Subscribes to the engine's event stream, reconnecting whenever it drops.
 * A frame that does not parse is skipped. `onOpen` is called on every
 * connection, the first included: whatever happened while the stream was
 * down, such as an engine that Android restarted, sent no event.
 */
export function useEngineStream(ready: boolean, onEvent: (event: RunEvent) => void, onOpen?: () => void) {
  const latest = useRef(onEvent);
  latest.current = onEvent;
  const opened = useRef(onOpen);
  opened.current = onOpen;

  useEffect(() => {
    if (!ready) return;
    return streamEngine(
      (event) => latest.current(event),
      () => opened.current?.(),
    );
  }, [ready]);
}

/** The app counts as away only once Android has sent it to the background. */
const appFront: Front = {
  active: () => AppState.currentState !== "background",
  watch: (changed) => {
    const sub = AppState.addEventListener("change", (next) => changed(next !== "background"));
    return () => sub.remove();
  },
};

/** The loop of useEngineStream, until the function it returns is called. */
function openStream(onEvent: (event: RunEvent) => void, onOpen: () => void): () => void {
  const control = new AbortController();
  let stopped = false;

  (async () => {
    while (!stopped) {
      try {
        for await (const line of events(control.signal, onOpen)) {
          if (stopped) return;
          let event: RunEvent;
          try {
            event = JSON.parse(line) as RunEvent;
          } catch {
            continue;
          }
          onEvent(event);
        }
      } catch {
        // Dropped connections are ordinary on a phone; the pause below
        // keeps an unreachable engine from turning this into a busy loop.
      }
      if (stopped) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
  })();

  return () => {
    stopped = true;
    control.abort();
  };
}

const streamEngine = whileInFront(openStream, appFront);

/**
 * Calls `read` whenever what a screen shows may be old: when the screen comes
 * into view, when the app comes back to the front and, with `runs`, on the
 * engine's events and whenever its stream connects. `runs` may name the only
 * events that concern the screen. A screen that only hears events misses
 * whatever happened while Android had the app frozen.
 */
export function useReadAgain(read: () => void, runs: boolean | readonly string[] = true) {
  const navigation = useNavigation();
  const latest = useRef(read);
  latest.current = read;
  // A key rather than the list, so a list written inline does not subscribe again on every render.
  const phases = typeof runs === "boolean" ? "" : runs.join(",");
  const listens = runs !== false;

  useEffect(
    () =>
      follow(
        {
          focus: (cue) => navigation.addListener("focus", cue),
          front: (cue) => {
            const sub = AppState.addEventListener("change", (next) => next === "active" && cue());
            return () => sub.remove();
          },
          stream: listens ? streamEngine : undefined,
        },
        () => latest.current(),
        phases ? phases.split(",") : undefined,
      ),
    [navigation, listens, phases],
  );
}
