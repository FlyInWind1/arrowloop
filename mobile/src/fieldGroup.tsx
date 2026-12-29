import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";

import { fieldPlace, rowPlace, type FieldSize } from "./layout";

interface Group {
  /** Where a field of this size stands, and how wide its box is there. */
  place: (size: FieldSize | undefined) => { width: number; below: boolean };
  sizes: Record<string, FieldSize>;
  /** Takes a field's size by its id, or null once the field is gone. */
  report: (id: string, size: FieldSize | null) => void;
}

export const Group = createContext<Group | null>(null);

/**
 * Gives the short fields inside it one width and one place. Every card is such
 * a group. With `apart` a field without room beside its name goes below it
 * alone and leaves the others where they are.
 */
export function FieldGroup({ apart = false, children }: { apart?: boolean; children: ReactNode }) {
  const [sizes, setSizes] = useState<Record<string, FieldSize>>({});
  const report = useCallback((id: string, size: FieldSize | null) => {
    setSizes((was) => {
      const old = was[id];
      if (size ? old && old.room === size.room && old.name === size.name && old.word === size.word && old.box === size.box && old.own === size.own : !old) return was;
      const { [id]: _, ...others } = was;
      return size ? { ...others, [id]: size } : others;
    });
  }, []);
  const group = useMemo(() => {
    const fields = Object.values(sizes);
    const all = fieldPlace(fields);
    return { place: (size: FieldSize | undefined) => (apart && size ? rowPlace(size, fields) : all), sizes, report };
  }, [apart, sizes, report]);
  return <Group.Provider value={group}>{children}</Group.Provider>;
}
