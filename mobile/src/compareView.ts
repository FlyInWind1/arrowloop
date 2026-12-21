import { diffRows, type ComparedSide, type Comparison, type DiffLine } from "../../web/src/lib/compare.ts";
import type { TranslationKey } from "./i18n";

/** The equal lines kept next to a change: fewer than the web's, since the phone shows one column. */
const CONTEXT = 2;

/** A line of the phone's diff with one number, the one of the side that holds it, or a folded run of equal lines. */
export type PhoneRow =
  | { kind: "line"; key: string; n: number; tone: DiffLine["kind"]; text: string }
  | { kind: "fold"; key: string; id: string; count: number; open: boolean };

/** The diff as the phone draws it, with each line's own number and the runs whose id is in `open` unfolded. */
export function phoneRows(lines: DiffLine[], open: ReadonlySet<string>): PhoneRow[] {
  return diffRows(lines, open, CONTEXT).map((row) => {
    if (row.kind === "fold") return { ...row, key: `fold-${row.id}` };
    const { line } = row;
    return {
      kind: "line",
      key: `${line.left ?? ""}-${line.right ?? ""}`,
      n: (line.kind === "right" ? line.right : line.left) ?? 0,
      tone: line.kind,
      text: line.text,
    };
  });
}

/** One row of the details of both sides, with whether the two differ. */
export type DetailRow = { label: TranslationKey; left: string; right: string; differs: boolean };

/** Each side's name, size and time, written by the screen's own formatters. */
export function detailRows(got: Comparison, write: { size: (n: number) => string; when: (iso: string) => string }): DetailRow[] {
  const rows: [TranslationKey, (v: ComparedSide) => string][] = [
    ["conflict.namedNow", (v) => v.path.split("/").pop() ?? v.path],
    ["conflict.size", (v) => write.size(v.size)],
    ["conflict.changed", (v) => write.when(v.mod)],
  ];
  return rows.map(([label, of]) => {
    const left = of(got.left);
    const right = of(got.right);
    return { label, left, right, differs: left !== right };
  });
}
