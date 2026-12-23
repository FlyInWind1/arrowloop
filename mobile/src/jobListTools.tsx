import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ownColor } from "../../web/src/lib/jobGroups";
import { filtering, JOB_SORTS, NO_FILTER, PLAIN_LOOK, readLook, type JobSort, type ListLook } from "../../web/src/lib/jobListView";
import { Dropdown } from "./choiceRow";
import { Field } from "./fields";
import { HeadIcon } from "./headIcon";
import { useT, type TranslationKey } from "./i18n";
import { space, text } from "./theme";
import { AxisLabel, Badge, Body, Button, PickRow, Sheet, useTheme } from "./ui";

// Filter and Sort over the phone's job list, as the web's
// components/JobListTools.tsx has them.

const KEY = "arrowloop.jobList";

export const SORT_NAME: Record<JobSort, TranslationKey> = {
  manual: "jobs.sort.manual",
  lastRun: "jobs.sort.lastRun",
  nextRun: "jobs.sort.nextRun",
  created: "jobs.sort.created",
  name: "jobs.sort.name",
};

const COLOR_NAME: Record<string, TranslationKey> = { "": "color.any", none: "color.none", own: "color.own" };

function colorName(color: string, t: (key: TranslationKey) => string): string {
  if (ownColor(color)) return `${t("color.own")} ${color}`;
  return t(COLOR_NAME[color] ?? (`color.${color}` as TranslationKey));
}

/** The order and the filter somebody set for the list, kept on this phone as the folded groups are. */
export function useListLook(): [ListLook, (next: ListLook) => void] {
  const [look, setLook] = useState<ListLook>(PLAIN_LOOK);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => setLook(readLook(raw)))
      .catch(() => {});
  }, []);
  const change = (next: ListLook) => {
    setLook(next);
    void AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
  };
  return [look, change];
}

/**
 * The two buttons beside the list's title, each opening its sheet: `bare` in
 * a phone's title row, beside the gear. Beside the side bar, where the page
 * has no title row, they stand above the cards.
 */
export function JobListTools({
  look,
  colors: worn,
  bare,
  onChange,
}: {
  look: ListLook;
  colors: string[];
  bare: boolean;
  onChange: (next: ListLook) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState<"filter" | "sort" | null>(null);
  const colors = ["", ...worn].map((value) => ({ value, label: colorName(value, t) }));

  const filtered = filtering(look.filter);
  const sorted = look.sort !== "manual";

  return (
    <View style={bare ? styles.bare : styles.buttons}>
      {bare ? (
        <>
          <HeadIcon glyph="IconFilter" label={t("list.filter")} active={filtered} onPress={() => setOpen("filter")} />
          <HeadIcon glyph="IconSort" label={t("list.sort")} active={sorted} onPress={() => setOpen("sort")} />
        </>
      ) : (
        <>
          <Button
            label={t("list.filter")}
            labelKey="list.filter"
            tone={filtered ? "accent" : "neutral"}
            wide={false}
            snug
            onPress={() => setOpen("filter")}
          />
          <Button
            label={t("list.sort")}
            labelKey="list.sort"
            tone={sorted ? "accent" : "neutral"}
            wide={false}
            snug
            onPress={() => setOpen("sort")}
          />
        </>
      )}

      <Sheet open={open === "filter"} title={t("list.filter")} onClose={() => setOpen(null)}>
        <Field
          label={t("jobs.filterText")}
          value={look.filter.text}
          placeholder={t("jobs.filterTextPlaceholder")}
          onChange={(value) => onChange({ ...look, filter: { ...look.filter, text: value } })}
        />
        <AxisLabel>{t("edit.color")}</AxisLabel>
        <Dropdown
          label={t("edit.color")}
          options={colors}
          value={look.filter.color}
          wide
          onChange={(color) => onChange({ ...look, filter: { ...look.filter, color } })}
        />
      </Sheet>
      <Sheet open={open === "sort"} title={t("jobs.sortTitle")} onClose={() => setOpen(null)}>
        {JOB_SORTS.map((sort) => (
          <PickRow
            key={sort}
            on={look.sort === sort}
            label={t(SORT_NAME[sort])}
            onPress={() => {
              onChange({ ...look, sort });
              setOpen(null);
            }}
          >
            <Body>{t(SORT_NAME[sort])}</Body>
          </PickRow>
        ))}
      </Sheet>
    </View>
  );
}

/** While a filter narrows the list, the line above the cards that says how and shows everything again. */
export function JobListNarrowed({ look, onChange }: { look: ListLook; onChange: (next: ListLook) => void }) {
  const { t } = useT();
  const { p } = useTheme();
  if (!filtering(look.filter)) return null;
  const what = [
    ...(look.filter.text.trim() ? [`${t("jobs.filterText")} "${look.filter.text.trim()}"`] : []),
    ...(look.filter.color ? [colorName(look.filter.color, t)] : []),
  ];
  return (
    <View style={styles.narrowed}>
      <Badge label={t("list.filtered")} tone="accent" />
      <Text style={[styles.what, { color: p.textSub }]}>{what.join(" · ")}</Text>
      <Button
        label={t("list.showAll")}
        labelKey="list.showAll"
        wide={false}
        snug
        onPress={() => onChange({ ...look, filter: NO_FILTER })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bare: { flexDirection: "row" },
  buttons: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
  narrowed: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  what: { fontSize: text.subline, flexGrow: 1, flexShrink: 1 },
});
