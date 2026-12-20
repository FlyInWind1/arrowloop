import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";

/** A set of ids kept on this phone, and a toggle that puts one in or takes it out. */
export function useKeptSet(key: string): [ReadonlySet<string>, (id: string) => void] {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    AsyncStorage.getItem(key)
      .then((raw) => {
        const ids = raw ? (JSON.parse(raw) as unknown) : [];
        if (Array.isArray(ids)) setKept(new Set(ids.filter((id): id is string => typeof id === "string")));
      })
      .catch(() => {});
  }, [key]);
  const toggle = (id: string) =>
    setKept((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      void AsyncStorage.setItem(key, JSON.stringify([...next])).catch(() => {});
      return next;
    });
  return [kept, toggle];
}
