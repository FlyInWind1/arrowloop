import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { SettingsBack } from "../settingsNav";
import { heldKey } from "../deviceConditions";
import { engine, type DeviceConditions, type DevicePolicy } from "../engine";
import { useT } from "../i18n";
import { useEngineSettings } from "../settings";
import { useWaiting } from "../waiting";
import { Field, LinesField, NumberField, Refusal } from "../fields";
import { api } from "../api";
import { space } from "../theme";
import { AxisLabel, Body, Button, Caption, ConfirmButton, Empty, Mono, Page, Section, Sheet, SubCard, Toggle } from "../ui";
import { addList, handOver, jobsUsing, LIST_EXAMPLE, stranded } from "../../../web/src/lib/sharedLists";

/** What concerns every job: the anomaly notes, the phone's run conditions, retries and the shared lists. */
export function SyncSettings() {
  const { t } = useT();
  const [policy, setPolicy] = useState<DevicePolicy | null>(null);

  const { settings, update } = useEngineSettings(true);
  const waiting = useWaiting();

  const refresh = useCallback(async () => {
    setPolicy(await engine.devicePolicy().catch(() => null));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Sends only the changed conditions; the bridge merges them with the rest. */
  const setConditions = (patch: Partial<DeviceConditions>) => {
    setPolicy((old) => (old ? { ...old, ...patch } : old));
    engine.setDevicePolicy(patch).then(refresh, () => refresh());
  };

  const anomalies = (settings?.anomalies ?? {}) as Record<string, unknown>;
  const saveAnomalies = (patch: Record<string, unknown>) =>
    update({ anomalies: { ...anomalies, ...patch } });

  const retry = (settings?.retry ?? {}) as Record<string, unknown>;
  const saveRetry = (patch: Record<string, unknown>) =>
    update({ retry: { ...retry, ...patch } });

  const heldAt = heldKey(policy);
  const held = heldAt ? t(heldAt) : "";

  return (
    <Page>
      <SettingsBack />
      {/* The two notes that hold nothing, and who hears about a finding. Off,
          the notes and their screen go; a brake still holds a job, and a
          held job is still told. */}
      <Section title={t("nav.anomalies")} hue={0}>
        <Toggle
          label={t("nav.anomalies")}
          hint={t("anomaly.moduleHint")}
          value={anomalies.off !== true}
          onChange={(on) => void saveAnomalies({ off: !on }).then(waiting.refresh)}
        />
        {anomalies.off !== true ? (
          <>
            <NumberField
              label={t("anomaly.failingAfter")}
              hint={t("anomaly.failingAfterHint")}
              value={String(anomalies.failingAfter ?? 3)}
              onChange={(v) => saveAnomalies({ failingAfter: clamp(v, 0, 50) })}
            />
            <NumberField
              label={t("anomaly.overdueDays")}
              hint={t("anomaly.overdueDaysHint")}
              unit={t("anomaly.overdueUnit")}
              value={String(anomalies.overdueDays ?? 2)}
              onChange={(v) => saveAnomalies({ overdueDays: clamp(v, 0, 365) })}
            />
            <Toggle
              label={t("anomaly.unusual")}
              hint={t("anomaly.unusualHint")}
              value={anomalies.unusual !== false}
              onChange={(unusual) => saveAnomalies({ unusual })}
            />
          </>
        ) : null}
        <Toggle
          label={t("anomaly.notifyHeld")}
          hint={t("phone.anomalyNotifyHeldHint")}
          value={anomalies.notifyHeld !== false}
          onChange={(notifyHeld) => saveAnomalies({ notifyHeld })}
        />
        {anomalies.off !== true ? (
          <Toggle
            label={t("anomaly.notifyNotes")}
            hint={t("anomaly.notifyNotesHint")}
            value={anomalies.notifyNotes === true}
            onChange={(notifyNotes) => saveAnomalies({ notifyNotes })}
          />
        ) : null}
      </Section>

      {/* Neither power condition holds a run started by hand. */}
      <Section title={t("sync.power")} hue={1}>
        <Toggle
          label={t("phone.charging")}
          hint={t("phone.chargingHint")}
          value={Boolean(policy?.onlyCharging)}
          onChange={(onlyCharging) => setConditions({ onlyCharging })}
        />
        {/* An empty box is zero, which turns the floor off. */}
        <Field
          label={t("phone.minBattery")}
          hint={t("phone.minBatteryHint")}
          keyboard="numeric"
          short
          unit="%"
          value={policy?.minBattery ? String(policy.minBattery) : ""}
          onChange={(v) => setConditions({ minBattery: clamp(v, 0, 95) ?? 0 })}
        />
      </Section>

      {/* Wifi and metered are separate questions: a wifi network marked
          metered passes the first and fails the second. */}
      <Section title={t("sync.network")} hue={2}>
        <Toggle
          label={t("phone.wifi")}
          hint={t("phone.wifiHint")}
          value={Boolean(policy?.onlyWifi)}
          onChange={(onlyWifi) => setConditions({ onlyWifi })}
        />
        <Toggle
          label={t("phone.metered")}
          hint={t("phone.meteredHint")}
          value={Boolean(policy?.notMetered)}
          onChange={(notMetered) => setConditions({ notMetered })}
        />
        <Toggle
          label={t("phone.roaming")}
          hint={t("phone.roamingHint")}
          value={Boolean(policy?.notRoaming)}
          onChange={(notRoaming) => setConditions({ notRoaming })}
        />
        {/* The condition the engine is holding runs on right now, if any. */}
        {held ? <Body>{held}</Body> : null}
      </Section>

      <Section title={t("settings.retry")} hint={t("retry.hint")} hue={3}>
        <NumberField
          label={t("retry.attempts")}
          value={retry.attempts === undefined ? "3" : String(retry.attempts)}
          onChange={(v) => saveRetry({ attempts: clamp(v, 0, 10) ?? 0 })}
        />
        {/* Minutes as a number, which needs no plural forms in translation. */}
        <NumberField
          label={t("retry.wait")}
          hint={t("retry.waitHint")}
          unit={t("schedule.unit.minute")}
          value={String(waitMinutes(retry.wait))}
          onChange={(v) => saveRetry({ wait: `${clamp(v, 1, 1440) ?? 5}m` })}
        />
      </Section>

      <SharedListsSection hue={4} />
    </Page>
  );
}

type Sets = Record<string, string[]>;

/**
 * The shared lists, which a job includes or excludes by name. A list's
 * patterns are written when its box is left, so a reload between two keys
 * cannot take back what was just typed.
 */
function SharedListsSection({ hue }: { hue: number }) {
  const { t } = useT();
  const [sets, setSets] = useState<Sets | null>(null);
  const [files, setFiles] = useState<{ lists: Sets; folder?: string }>({ lists: {} });
  const [drafts, setDrafts] = useState<Sets>({});
  const [naming, setNaming] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  // What a deletion did to the jobs that used the list.
  const [told, setTold] = useState<string | null>(null);

  const read = useCallback(() => {
    api.readSettings().then(
      (s) => {
        setSets((s.excludeSets as Sets | undefined) ?? {});
        setFiles({ lists: (s.listFiles as Sets | undefined) ?? {}, folder: s.listsFolder as string | undefined });
      },
      () => setSets({}),
    );
  }, []);
  useEffect(read, [read]);

  // When the engine refuses the lists, its reason shows and the stored lists
  // come back, so the screen never claims what was not saved.
  const save = async (next: Sets) => {
    setSets(next);
    try {
      await api.writeSettings({ excludeSets: next });
      setRefused(null);
    } catch (e) {
      setRefused((e as Error).message);
      read();
    }
  };

  if (!sets) return null;
  const names = Object.keys(sets).sort();
  // A list still named by a job would make the engine refuse the settings,
  // so the jobs take over its patterns first, which changes nothing for them.
  // An empty list a job takes all its files from cannot go: the job would be
  // left taking every file.
  const remove = async (name: string) => {
    const { [name]: _, ...rest } = sets;
    const config = await api.config();
    const blocked = stranded(config.jobs, name, sets[name] ?? []);
    if (blocked.length > 0) return setRefused(t("sets.removeStranded", { name: blocked.join(", ") }));
    const count = jobsUsing(config.jobs, name);
    if (count > 0) {
      try {
        await api.writeConfig({ ...config, jobs: handOver(config.jobs, name, sets[name] ?? []) });
      } catch (e) {
        return setRefused((e as Error).message);
      }
    }
    setTold(count > 0 ? t("sets.removeUsed", { count }) : null);
    void save(rest);
  };
  const typed = naming ?? "";
  const added = typed.trim() in files.lists ? null : addList(sets, typed);
  const add = () => {
    if (!added) return;
    setNaming(null);
    void save(added);
  };

  return (
    <Section title={t("engine.sets")} hint={t("engine.setsHint")} hue={hue}>
      {names.length === 0 && Object.keys(files.lists).length === 0 ? (
        <Empty nested art="lists" title={t("sets.none")} />
      ) : null}
      {names.map((name) => (
        <SubCard key={name}>
          <LinesField
            label={name}
            hint={t("sets.patternsHint")}
            note={t("sets.patterns")}
            placeholder={LIST_EXAMPLE}
            value={drafts[name] ?? sets[name]!}
            onChange={(list) => setDrafts((was) => ({ ...was, [name]: list }))}
            onBlur={() => {
              const draft = drafts[name];
              if (!draft) return;
              setDrafts(({ [name]: _, ...rest }) => rest);
              void save({ ...sets, [name]: draft });
            }}
            end={<ConfirmButton label={t("action.delete")} labelKey="action.delete" onConfirm={() => void remove(name)} />}
          />
        </SubCard>
      ))}
      {Object.keys(files.lists)
        .sort()
        .map((name) => (
          <SubCard key={name}>
            <FileList name={name} patterns={files.lists[name]!} folder={files.folder} />
          </SubCard>
        ))}
      {told ? <Caption>{told}</Caption> : null}
      {refused ? <Refusal text={refused} /> : null}
      <Button label={t("sets.new")} labelKey="sets.new" onPress={() => setNaming("")} />
      <Sheet
        open={naming !== null}
        centred
        title={t("sets.new")}
        onClose={() => setNaming(null)}
        foot={
          <>
            <Button label={t("confirm.cancel")} labelKey="confirm.cancel" wide={false} onPress={() => setNaming(null)} />
            <Button label={t("sets.add")} labelKey="sets.add" tone="accent" wide={false} disabled={!added} onPress={add} />
          </>
        }
      >
        <Field label={t("sets.newName")} value={typed} onChange={setNaming} />
      </Sheet>
    </Section>
  );
}

/**
 * A list read from a file in the lists folder. Edit opens the file as it is
 * written, comments and blank lines too, and Save writes it back at once.
 */
function FileList({ name, patterns, folder = "lists" }: { name: string; patterns: string[]; folder?: string }) {
  const { t } = useT();
  const [shown, setShown] = useState(patterns);
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setShown(patterns), [patterns]);

  const open = () => {
    setSaved(false);
    api.listText(name).then(
      (list) => {
        setDraft(list.text);
        setRefused(null);
      },
      (e: Error) => setRefused(e.message),
    );
  };
  const save = async () => {
    if (draft === null) return;
    setBusy(true);
    try {
      const answer = await api.saveList(name, draft);
      setShown(answer.patterns ?? []);
      setDraft(null);
      setRefused(null);
      setSaved(true);
    } catch (e) {
      // The engine names the refused line in its message.
      setRefused((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    setDraft(null);
    setRefused(null);
  };

  return (
    <View style={styles.list}>
      {draft === null ? (
        <>
          <AxisLabel>{name}</AxisLabel>
          <Mono>{shown.join("\n")}</Mono>
        </>
      ) : (
        <Field label={name} value={draft} onChange={setDraft} multiline error={refused ?? undefined} />
      )}
      {draft === null && refused ? <Refusal text={refused} /> : null}
      {saved ? <Body muted>{t("sets.fileSaved", { name })}</Body> : null}
      <Body muted>{t("sets.fromFile", { file: `${folder}/${name}.txt` })}</Body>
      <View style={styles.end}>
        {draft === null ? (
          <Button label={t("action.edit")} labelKey="action.edit" wide={false} onPress={open} />
        ) : (
          <>
            <Button label={t("confirm.cancel")} labelKey="confirm.cancel" wide={false} onPress={cancel} />
            <Button label={t("edit.save")} labelKey="edit.save" tone="accent" wide={false} busy={busy} onPress={() => void save()} />
          </>
        )}
      </View>
    </View>
  );
}

/**
 * Converts the stored Go duration to whole minutes. An unreadable value shows
 * the engine's default of 5, which is what applies.
 */
function waitMinutes(raw: unknown): number {
  const match = /^(\d+)(m|h)$/.exec(String(raw ?? ""));
  if (!match) return 5;
  const n = Number(match[1]);
  return match[2] === "h" ? n * 60 : n;
}

/**
 * Clamps a typed number to the range the engine accepts. An empty box gives
 * undefined, meaning the built-in default, which is not the same as zero.
 */
function clamp(text: string, low: number, high: number): number | undefined {
  const value = Number(text.replace(/[^\d]/g, ""));
  if (!text.trim() || Number.isNaN(value)) return undefined;
  return Math.min(high, Math.max(low, value));
}

const styles = StyleSheet.create({
  list: { gap: space.xs },
  end: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
});
