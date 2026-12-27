import { useState } from "react";

import { addList, LIST_EXAMPLE } from "../../web/src/lib/sharedLists";
import { Field, LinesField, Refusal } from "./fields";
import { useT } from "./i18n";
import { PatternExamples } from "./patternExamples";
import { Button, Sheet } from "./ui";

type Lists = Record<string, string[]>;

/** The window for a new shared list: its name and what it matches. */
export function NewListWindow({
  lists,
  files = {},
  refused,
  onSave,
  onClose,
}: {
  lists: Lists;
  /** The lists read from files, whose names are taken too. */
  files?: Lists;
  /** The engine's reason for not taking the list. */
  refused?: string | null;
  onSave: (next: Lists, name: string) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [patterns, setPatterns] = useState<string[]>([]);
  const typed = name.trim();
  const added = typed in files ? null : addList(lists, typed);
  return (
    <Sheet
      open
      centred
      title={t("sets.new")}
      onClose={onClose}
      foot={
        <>
          <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={onClose} />
          <Button
            label={t("sets.add")}
            labelKey="sets.add"
            tone="accent"
            disabled={!added}
            onPress={() => added && onSave({ ...added, [typed]: patterns }, typed)}
          />
        </>
      }
    >
      <Field label={t("edit.name")} value={name} onChange={setName} />
      <LinesField
        label={t("sets.patterns")}
        hint={t("sets.patternsHint")}
        end={<PatternExamples small />}
        placeholder={LIST_EXAMPLE}
        value={patterns}
        onChange={setPatterns}
      />
      {refused ? <Refusal text={refused} /> : null}
    </Sheet>
  );
}
