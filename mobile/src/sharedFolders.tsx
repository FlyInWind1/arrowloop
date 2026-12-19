import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { api, type ConnectInfo } from "./api";
import { ChoiceRow } from "./choiceRow";
import { Field, Refusal } from "./fields";
import { FolderPicker } from "./FolderPicker";
import { Glyph } from "./glyphs";
import { useT, type TranslationKey } from "./i18n";
import { space } from "./theme";
import { Body, Button, Caption, Choice, Empty, Row, Section, SubCard, useConfirmWindow } from "./ui";
import { optionLabel } from "../../web/src/lib/optionNames";
import {
  newShareId,
  pairedDevices,
  shareChoice,
  shareName,
  unlisted,
  withoutShare,
  withShare,
  type Shared,
  type SharedFolder,
} from "../../web/src/lib/shares";

export const PEER = "arrowloop-peer";

/**
 * The device and the shared folder of a paired-device target, as on the web's
 * form. A device or folder saved earlier that the group does not list stays
 * on offer under its id, so opening the target cannot drop it.
 */
export function PeerField({
  values,
  onChange,
}: {
  values: Record<string, string>;
  onChange: (next: { member: string; share: string }) => void;
}) {
  const { t } = useT();
  const member = values.member ?? "";
  const share = values.share ?? "";
  const [group, setGroup] = useState<ConnectInfo | null>(null);
  const [listed, setListed] = useState<{ member: string; shares: Shared[] | null; failed?: TranslationKey }>({
    member: "",
    shares: null,
  });

  useEffect(() => {
    api.connect().then(setGroup, () => setGroup(null));
  }, []);

  useEffect(() => {
    if (!member) return;
    let current = true;
    api.instanceShares(member).then(
      (shares) => current && setListed({ member, shares }),
      (e) => current && setListed({ member, shares: null, failed: unlisted(e) }),
    );
    return () => {
      current = false;
    };
  }, [member]);

  const devices = pairedDevices(group);
  const pairing = t("settings.pairing");
  const deviceOptions = devices.map((d) => ({
    value: d.id,
    label: d.away ? t("targets.peer.away", { name: d.name || d.id }) : d.name || d.id,
  }));
  if (member && !devices.some((d) => d.id === member)) deviceOptions.push({ value: member, label: member });

  // Undefined while the device's folders are on the way, null when it could not be asked.
  const shares = listed.member === member ? listed.shares : undefined;
  const shareOptions = (shares ?? []).map((s) => ({ value: s.id, label: shareChoice(s, t) }));
  if (share && !shareOptions.some((o) => o.value === share)) shareOptions.push({ value: share, label: share });

  if (group && !deviceOptions.length) return <Body muted>{t("targets.peer.noDevices", { pairing })}</Body>;

  return (
    <View style={styles.group}>
      <ChoiceRow
        label={optionLabel("member", t, PEER)}
        hint={t("targets.peer.deviceHint")}
        value={member}
        onChange={(next) => onChange({ member: next, share: "" })}
        options={[{ value: "", label: t("targets.peer.pickDevice") }, ...deviceOptions]}
      />
      {member ? (
        <>
          <ChoiceRow
            label={t("targets.peer.share")}
            hint={t("targets.peer.shareHint")}
            value={share}
            onChange={(next) => onChange({ member, share: next })}
            options={[{ value: "", label: t("targets.peer.pickShare") }, ...shareOptions]}
          />
          {shares === null && listed.failed ? <Caption>{t(listed.failed)}</Caption> : null}
          {shares?.length === 0 ? <Caption>{t("targets.peer.noShares", { pairing })}</Caption> : null}
        </>
      ) : null}
    </View>
  );
}

/**
 * The folders this phone shares with the devices paired with it, as on the
 * web's Targets tile. The engine keeps the list whole, so every change writes
 * all of it.
 */
export function SharesSection({ hue }: { hue: number }) {
  const { t } = useT();
  const [shares, setShares] = useState<SharedFolder[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SharedFolder | null>(null);
  const confirm = useConfirmWindow();

  const load = useCallback(() => {
    api.readSettings().then(
      (s) => setShares((s.shares as SharedFolder[] | undefined) ?? []),
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(load, [load]);

  const save = async (next: SharedFolder[]) => {
    await api.writeSettings({ shares: next });
    setError("");
    load();
  };

  const remove = (share: SharedFolder) =>
    confirm.ask({
      title: t("shares.removeTitle", { name: shareName(share) }),
      message: t("shares.removeStakes"),
      confirmLabel: t("shares.stop"),
      confirmLabelKey: "shares.stop",
      verb: "remove",
      onConfirm: () => void save(withoutShare(shares ?? [], share.id)).catch((e: Error) => setError(e.message)),
    });

  return (
    <Section title={t("shares.title")} hint={t("shares.hint")} hue={hue}>
      {shares?.length === 0 && !editing ? <Empty nested glyph="IconFolder" title={t("shares.none")} /> : null}
      {(shares ?? []).map((share) =>
        editing?.id === share.id ? null : (
          <SubCard key={share.id} title={shareName(share)}>
            <Body>{share.path}</Body>
            <Caption>{t(share.write ? "shares.readWrite" : "shares.readOnly")}</Caption>
            <View style={styles.actions}>
              <Button label={t("edit.remove")} labelKey="edit.remove" glyph="IconTrash" onPress={() => remove(share)} />
              <Button label={t("shares.edit")} labelKey="shares.edit" glyph="IconPencil" onPress={() => setEditing(share)} />
            </View>
          </SubCard>
        ),
      )}
      {editing ? (
        <ShareForm
          share={editing}
          isNew={!(shares ?? []).some((s) => s.id === editing.id)}
          onSave={async (share) => {
            await save(withShare(shares ?? [], share));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      ) : shares ? (
        <View style={styles.actions}>
          <Button
            label={t("shares.add")}
            labelKey="shares.add"
            glyph="IconAdd"
            onPress={() => setEditing({ id: newShareId(shares.map((s) => s.id)), name: "", path: "", write: false })}
          />
        </View>
      ) : null}
      {error ? <Refusal text={error} /> : null}
      {confirm.window}
    </Section>
  );
}

/** One shared folder's name, place and access, for a new one or one shared already. */
function ShareForm({
  share,
  isNew,
  onSave,
  onClose,
}: {
  share: SharedFolder;
  isNew: boolean;
  onSave: (share: SharedFolder) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(share.name ?? "");
  const [path, setPath] = useState(share.path);
  const [write, setWrite] = useState(!!share.write);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState("");

  const save = async () => {
    setBusy(true);
    setRefused("");
    try {
      await onSave({ ...share, name: name.trim(), path: path.trim(), write });
    } catch (e) {
      setRefused((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SubCard title={isNew ? t("shares.add") : shareName(share)}>
      <Field label={t("edit.name")} hint={t("shares.nameHint")} value={name} onChange={setName} />
      <Field label={t("shares.folder")} hint={t("shares.folderHint")} value={path} onChange={setPath} />
      <Button
        label={t("pick.title")}
        labelKey="pick.title"
        mark={(ink) => <Glyph name="IconFolder" color={ink} />}
        onPress={() => setPicking(true)}
      />
      <FolderPicker
        visible={picking}
        start={path}
        onPick={(picked) => {
          setPath(picked);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      <Row label={t("shares.access")} hint={t("shares.accessHint")} />
      <Choice
        value={write ? "write" : "read"}
        onChange={(next) => setWrite(next === "write")}
        options={[
          { value: "read", label: t("shares.readOnly") },
          { value: "write", label: t("shares.readWrite") },
        ]}
      />
      {refused ? <Refusal text={refused} /> : null}
      <View style={styles.actions}>
        <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={onClose} />
        <Button
          label={t("edit.save")}
          labelKey="edit.save"
          tone="accent"
          busy={busy}
          disabled={busy || !name.trim() || !path.trim()}
          onPress={() => void save()}
        />
      </View>
    </SubCard>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  // Wraps, or two long labels clip on a narrow phone.
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: space.sm },
});
