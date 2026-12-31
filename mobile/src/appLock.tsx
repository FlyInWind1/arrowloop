import { StatusBar } from "expo-status-bar";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";

import { engine } from "./engine";
import { useT } from "./i18n";
import { LockScreen } from "./lockScreen";
import { useAppearance } from "./settings";
import { useTheme } from "./ui";

const Locked = createContext(false);

/** Whether the app waits for the phone's lock and must draw nothing of its own. */
export const useLocked = () => useContext(Locked);

/**
 * Time in the background before the lock closes again. Locking at once would
 * ask for the PIN after every glance at a message.
 */
const AWAY_MS = 60 * 1000;

/**
 * The optional lock in front of the whole app, since the job list alone shows
 * every synced path. What it holds stays mounted, so the engine starts behind it.
 */
export function AppLock({ children }: { children: ReactNode }) {
  const { lock } = useAppearance();
  const { t } = useT();
  const { scheme } = useTheme();
  const [locked, setLocked] = useState(lock);
  // The lock screen outlasts the lock while its picture opens the way.
  const [shown, setShown] = useState(lock);
  // Counts the locks: one that closes while the last picture still opens starts with a picture of its own.
  const [turn, setTurn] = useState(0);
  const left = useRef(0);

  const unlock = useCallback(() => {
    engine.confirmDeviceLock(t("settings.locked"), t("settings.lockHint")).then(
      (ok) => ok && setLocked(false),
      () => {},
    );
  }, [t]);

  useEffect(() => {
    // Switching the lock on takes effect the next time the app is left.
    if (!lock) setLocked(false);
  }, [lock]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        if (lock && left.current && Date.now() - left.current > AWAY_MS) {
          setLocked(true);
          setShown(true);
          setTurn((n) => n + 1);
        }
        left.current = 0;
      } else if (next === "background") {
        left.current = Date.now();
      }
    });
    return () => sub.remove();
  }, [lock]);

  // A locked app opens straight into the phone's own unlock dialog.
  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  return (
    <Locked.Provider value={locked}>
      {children}
      {shown ? (
        <>
          <StatusBar style={scheme === "light" ? "dark" : "light"} />
          <LockScreen key={turn} locked={locked} onUnlock={unlock} onGone={() => setShown(false)} />
        </>
      ) : null}
    </Locked.Provider>
  );
}
