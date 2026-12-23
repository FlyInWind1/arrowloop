import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";

import { fieldPlace, type FieldSize } from "./layout";

interface Group {
  width: number;
  below: boolean;
  /** Takes a field's size by its id, or null once the field is gone. */
  report: (id: string, size: FieldSize | null) => void;
}

export const Group = createContext<Group | null>(null);

/** Gives the short fields inside it one width and one place. Every card is such a group. */
export function FieldGroup({ children }: { children: ReactNode }) {
  const [sizes, setSizes] = useState<Record<string, FieldSize>>({});
  const report = useCallback((id: string, size: FieldSize | null) => {
    setSizes((was) => {
      const old = was[id];
      if (size ? old && old.room === size.room && old.name === size.name && old.box === size.box : !old) return was;
      const { [id]: _, ...others } = was;
      return size ? { ...others, [id]: size } : others;
    });
  }, []);
  const group = useMemo(() => ({ ...fieldPlace(Object.values(sizes)), report }), [sizes, report]);
  return <Group.Provider value={group}>{children}</Group.Provider>;
}
