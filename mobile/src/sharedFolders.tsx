import { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { api, type ConnectInfo } from "./api";
import { ButtonRow } from "./buttonRow";
import { ChoiceRow } from "./choiceRow";
import { Field, Refusal } from "./fields";
import { FolderPicker } from "./FolderPicker";
import { Glyph } from "./glyphs";
import { useT, type TranslationKey } from "./i18n";
import type { MoreStack, Nav } from "./nav";
import { space } from "./theme";
import { Body, Button, Caption, ConfirmButton, Empty, Section, Sheet, SubCard } from "./ui";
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
  const nav = useNavigation<Nav<MoreStack>>();
  const [asked, setAsked] = useState(0);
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
  }, [member, asked]);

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

  // A folder saved before keeps its selector, which still names it.
  const bare = shares?.length === 0 && !share;

  if (group && !deviceOptions.length) {
    return (
      <>
        <Empty nested art="instances" title={t("targets.peer.noDevices")} />
        <ButtonRow centred>
          <Button
            label={pairing}
            labelKey="settings.pairing"
            glyph="IconLink"
            tone="accent"
            onPress={() => nav.navigate("Pairing")}
          />
        </ButtonRow>
      </>
    );
  }

  return (
    <View style={styles.group}>
      <ChoiceRow
        label={optionLabel("member", t, PEER)}
        hint={bare ? t("targets.peer.noShares", { targets: t("nav.targets") }) : undefined}
        value={member}
        onChange={(next) => onChange({ member: next, share: "" })}
        options={[{ value: "", label: t("targets.peer.pickDevice") }, ...deviceOptions]}
      />
      {member && !bare ? (
        <ChoiceRow
          label={t("targets.peer.share")}
          hint={t("targets.peer.shareHint")}
          value={share}
          onChange={(next) => onChange({ member, share: next })}
          options={[{ value: "", label: t("targets.peer.pickShare") }, ...shareOptions]}
        />
      ) : null}
      {shares === null && listed.failed ? <Caption>{t(listed.failed)}</Caption> : null}
      {bare ? (
        <>
          <Empty nested art="shares" title={t("targets.peer.sharesNone")} />
          <ButtonRow centred>
            <Button label={t("relay.checkAgain")} labelKey="relay.checkAgain" onPress={() => setAsked((n) => n + 1)} />
          </ButtonRow>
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

  return (
    <Section title={t("shares.title")} hint={t("shares.hint")} hue={hue}>
      {shares?.length === 0 ? <Empty nested art="shares" title={t("shares.none")} /> : null}
      {(shares ?? []).map((share) => (
        <SubCard key={share.id} title={shareName(share)}>
          <Body>{share.path}</Body>
          <Caption>{t(share.write ? "shares.readWrite" : "shares.readOnly")}</Caption>
          <ButtonRow>
            <ConfirmButton
              label={t("edit.remove")}
              labelKey="edit.remove"
              glyph="IconTrash"
              hint={t("shares.removeStakes")}
              verb="remove"
              onConfirm={() => save(withoutShare(shares ?? [], share.id)).catch((e: Error) => setError(e.message))}
            />
            <Button label={t("shares.edit")} labelKey="shares.edit" glyph="IconPencil" onPress={() => setEditing(share)} />
          </ButtonRow>
        </SubCard>
      ))}
      {shares ? (
        <ButtonRow centred={shares.length === 0}>
          <Button
            label={t("shares.add")}
            labelKey="shares.add"
            glyph="IconAdd"
            onPress={() => setEditing({ id: newShareId(shares.map((s) => s.id)), name: "", path: "", write: false })}
          />
        </ButtonRow>
      ) : null}
      {editing ? (
        <ShareWindow
          share={editing}
          isNew={!(shares ?? []).some((s) => s.id === editing.id)}
          onSave={async (share) => {
            await save(withShare(shares ?? [], share));
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {error ? <Refusal text={error} /> : null}
    </Section>
  );
}

/** The window for one shared folder's name, place and access, a new one or one shared already. */
function ShareWindow({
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
    <Sheet
      open
      centred
      title={isNew ? t("shares.add") : shareName(share)}
      onClose={onClose}
      foot={
        <>
          <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={onClose} />
          <Button
            label={t("edit.save")}
            labelKey="edit.save"
            tone="accent"
            busy={busy}
            disabled={busy || !name.trim() || !path.trim()}
            onPress={() => void save()}
          />
        </>
      }
    >
      <Field label={t("edit.name")} hint={t("shares.nameHint")} value={name} onChange={setName} />
      <Field label={t("shares.folder")} value={path} onChange={setPath} />
      <ButtonRow>
        <Button
          label={t("pick.title")}
          labelKey="pick.title"
          mark={(ink) => <Glyph name="IconFolder" color={ink} />}
          onPress={() => setPicking(true)}
        />
      </ButtonRow>
      <FolderPicker
        visible={picking}
        start={path}
        onPick={(picked) => {
          setPath(picked);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      <ChoiceRow
        label={t("shares.access")}
        value={write ? "write" : "read"}
        onChange={(next) => setWrite(next === "write")}
        options={[
          { value: "read", label: t("shares.readOnly") },
          { value: "write", label: t("shares.readWrite") },
        ]}
      />
      {refused ? <Refusal text={refused} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
});
