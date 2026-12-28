import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import { componentText } from "@glimstone/core/componentTexts";
import {
  createEncryptionCardFlow,
  encryptionBand,
  type EncryptionCardOptions,
  encryptionCodesFile,
  encryptionCodesLeft,
  encryptionPasswordError,
} from "@glimstone/core/encryptionCard";
import { signInShortHint } from "@glimstone/core/signIn";
import { withApp } from "@glimstone/core/versionCards";

import type { AppKey } from "../../web/src/lib/appKey";
import { errorText } from "../../web/src/lib/errorText";
import { api, EngineError } from "./api";
import { ButtonRow } from "./buttonRow";
import { engine } from "./engine";
import { Field } from "./fields";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { codesFor } from "./recoveryCodes";
import { mixHex, space, text } from "./theme";
import { Body, Button, Caption, ConfirmButton, Empty, Mono, OnWell, Pair, Section, Sheet, useTheme } from "./ui";

const APP = "ArrowLoop";

// The length from which a password is no longer called short, as on the web.
const MIN_PASSWORD = 12;

/**
 * The web's Security tile for an app without a sign-in: the password that
 * encrypts everything, and the recovery codes that stand in for it.
 */
export function SecuritySections({ hue }: { hue: number }) {
  const [key, setKey] = useState<AppKey | null>(null);
  useEffect(() => {
    let live = true;
    api.key().then(
      (got) => live && setKey(got),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (!key) return null;
  return (
    <>
      <PasswordSection appKey={key} onKey={setKey} hue={hue} />
      <EncryptionSection appKey={key} onKey={setKey} hue={hue + 1} />
    </>
  );
}

function PasswordSection({ appKey, onKey, hue }: { appKey: AppKey; onKey: (key: AppKey) => void; hue: number }) {
  const { t, lang } = useT();
  const [form, setForm] = useState<"set" | "remove" | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [refused, setRefused] = useState("");
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const words = componentText(lang).appPasswordCard;
  const had = appKey.sealed;
  const differs = again !== "" && !next.startsWith(again);

  const show = (which: typeof form) => {
    // Android leaves the keyboard up when the field goes away.
    Keyboard.dismiss();
    setForm(which);
    setCurrent("");
    setNext("");
    setAgain("");
    setRefused("");
    setSaid("");
  };

  const send = (password: string) => {
    setBusy(true);
    setRefused("");
    setSaid("");
    api
      .setAppPassword(current, password)
      .then((key) => {
        onKey(key);
        show(null);
      })
      .catch((e: unknown) => {
        if (e instanceof EngineError && e.code === "wrongPassword") setRefused(words.wrong);
        else setSaid(errorText(t, e));
      })
      .finally(() => setBusy(false));
  };

  const short = signInShortHint(words.short, next, MIN_PASSWORD);
  return (
    <Section title={words.title} hint={withApp(words.hint, APP)} hue={hue}>
      {form === null ? (
        <>
          {had ? <Pair label={words.title} value={words.set} /> : <Empty nested signIn art="password" title={words.none} />}
          <ButtonRow centred={!had}>
            {had ? <Button label={words.remove} glyph="IconKeyRevoke" onPress={() => show("remove")} /> : null}
            <Button
              label={had ? words.change : words.add}
              glyph={had ? "IconPencil" : "IconKey"}
              onPress={() => show("set")}
            />
          </ButtonRow>
        </>
      ) : (
        <>
          {had ? (
            <Field label={words.current} secret value={current} onChange={setCurrent} error={refused || undefined} />
          ) : null}
          {form === "set" ? (
            <>
              <Field
                label={words.next}
                secret
                value={next}
                onChange={(typed) => {
                  setNext(typed);
                  if (typed === "") setAgain("");
                }}
              />
              <Field
                label={words.passwordField.confirm}
                secret
                value={again}
                onChange={setAgain}
                error={differs ? words.passwordField.mismatch : undefined}
              />
              {short ? <Caption>{short}</Caption> : null}
            </>
          ) : (
            <Body>{withApp(words.removeText, APP)}</Body>
          )}
          {said ? <Body>{said}</Body> : null}
          <ButtonRow>
            <Button label={words.cancel} labelKey="confirm.cancel" onPress={() => show(null)} />
            {form === "set" ? (
              <Button
                label={words.save}
                glyph="IconKey"
                tone="accent"
                busy={busy}
                disabled={busy || next === "" || next !== again || (had && !current)}
                onPress={() => send(next)}
              />
            ) : (
              <Button
                label={words.remove}
                glyph="IconKeyRevoke"
                busy={busy}
                disabled={busy || !current}
                onPress={() => send("")}
              />
            )}
          </ButtonRow>
        </>
      )}
    </Section>
  );
}

function EncryptionSection({ appKey, onKey, hue }: { appKey: AppKey; onKey: (key: AppKey) => void; hue: number }) {
  const { t, lang } = useT();
  const words = componentText(lang).encryptionCard;
  const [copied, setCopied] = useState(0);
  const [said, setSaid] = useState("");
  const newCodes = codesFor(
    (current) =>
      api.newKeyCodes(current).then((made) => {
        onKey({ ...appKey, codes: made.codes.length });
        return made;
      }),
    (e) => errorText(t, e),
  );
  const options: EncryptionCardOptions = { text: words, app: APP, signedOff: true, onNewCodes: newCodes, notify: setSaid };
  const latest = useRef(options);
  latest.current = options;
  const [flow] = useState(() => createEncryptionCardFlow(() => latest.current));
  const s = useSyncExternalStore(flow.subscribe, flow.state);

  const make = () => {
    setSaid("");
    void flow.make();
  };
  // Android leaves the keyboard up when the field it types into goes away.
  useEffect(() => {
    if (s.asking) return () => Keyboard.dismiss();
  }, [s.asking]);
  const list = s.codes?.join("\n") ?? "";
  return (
    <Section title={words.title} hint={withApp(words.hint, APP)} hue={hue}>
      <KeyBand appKey={appKey} />
      {appKey.sealed ? (
        <>
          <Pair label={words.codes} hint={words.codesHint} value={encryptionCodesLeft(appKey.codes, words)} />
          {s.asking ? (
            <>
              <Field label={words.current} secret value={s.password} onChange={flow.setPassword} error={encryptionPasswordError(s, words)} />
              <ButtonRow>
                <Button label={words.cancel} labelKey="confirm.cancel" onPress={flow.cancel} />
                <Button
                  label={words.codesNew}
                  glyph="IconAdd"
                  tone="accent"
                  busy={s.busy}
                  disabled={!s.password}
                  shake={s.refusal?.count}
                  onPress={make}
                />
              </ButtonRow>
            </>
          ) : (
            <ButtonRow>
              {appKey.codes > 0 ? (
                <ConfirmButton label={words.codesAgain} labelKey="signIn.newCodes" verb="overwrite" onConfirm={make} />
              ) : (
                <Button label={words.codesNew} glyph="IconAdd" onPress={make} />
              )}
            </ButtonRow>
          )}
        </>
      ) : null}
      {said ? <Body>{said}</Body> : null}
      <Sheet
        open={s.codes !== null}
        title={words.codes}
        centred
        onClose={flow.close}
        foot={<Button label={words.saved} labelKey="signIn.confirm" tone="accent" onPress={flow.close} />}
      >
        <Body>{words.codesText}</Body>
        <Mono>{list}</Mono>
        <ButtonRow>
          <Button
            label={words.copy}
            labelKey="signIn.copy"
            confirm={copied}
            onPress={() => void engine.copy(list, true).then(() => setCopied((n) => n + 1))}
          />
          <Button
            label={words.download}
            glyph="IconDownload"
            onPress={() => void engine.saveText(encryptionCodesFile(APP), `${list}\n`).catch((e: Error) => setSaid(e.message))}
          />
        </ButtonRow>
      </Sheet>
    </Section>
  );
}

/** What the lock says about the key: a title and a line, on the accent's ground as on the backups card. */
function KeyBand({ appKey }: { appKey: AppKey }) {
  const { lang } = useT();
  const { p, corners, accent, accentGlyphLit } = useTheme();
  const band = encryptionBand(appKey, appKey.sealed, componentText(lang).encryptionCard, APP);
  const warn = band.tone === "warn";
  return (
    <View style={[styles.band, { backgroundColor: mixHex(p.surface, warn ? p.warnSolid : accent, 0.12), ...corners.control }]}>
      <OnWell.Provider value>
        <View style={styles.bandHead}>
          <Glyph name={warn ? "IconUnlock" : "IconLock"} color={warn ? p.warnInk : accentGlyphLit} size={22} />
          <Text style={[styles.bandTitle, { color: p.text }]}>{band.title}</Text>
        </View>
        <Body>{band.line}</Body>
      </OnWell.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.sm, padding: space.lg },
  bandHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  bandTitle: { flexShrink: 1, fontSize: text.section, fontWeight: "600" },
});
