import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { componentText } from "@glimstone/core/componentTexts";
import { signInShortHint } from "@glimstone/core/signIn";

import { keyBand, type AppKey } from "../../web/src/lib/appKey";
import { errorText } from "../../web/src/lib/errorText";
import { api, EngineError } from "./api";
import { engine } from "./engine";
import { Field } from "./fields";
import { Glyph } from "./glyphs";
import { useT } from "./i18n";
import { mixHex, space, text } from "./theme";
import { Body, Button, Caption, ConfirmButton, Mono, OnWell, Pair, Section, Sheet, useTheme } from "./ui";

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
  const words = componentText(lang).passwordField;
  const had = appKey.sealed;
  const differs = again !== "" && !next.startsWith(again);

  const show = (which: typeof form) => {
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
        if (e instanceof EngineError && e.code === "wrongPassword") setRefused(t("signin.tile.password.wrongCurrent"));
        else setSaid(errorText(t, e));
      })
      .finally(() => setBusy(false));
  };

  const short = signInShortHint(t("password.longerIsSafer", { count: "{min}" }), next, MIN_PASSWORD);
  return (
    <Section title={t("login.password")} hint={t("appPassword.hint")} hue={hue}>
      {form === null ? (
        <>
          <Pair label={t("login.password")} value={t(had ? "signin.tile.password.set" : "signin.tile.password.none")} />
          <View style={styles.buttons}>
            <Button
              label={t(had ? "signin.tile.password.change" : "signin.tile.password.add")}
              labelKey={had ? "signIn.edit" : "password.saveFirst"}
              onPress={() => show("set")}
            />
            {had ? <Button label={t("password.remove")} labelKey="password.remove" onPress={() => show("remove")} /> : null}
          </View>
        </>
      ) : (
        <>
          {had ? (
            <Field label={t("password.current")} secret value={current} onChange={setCurrent} error={refused || undefined} />
          ) : null}
          {form === "set" ? (
            <>
              <Field label={t("password.new")} secret value={next} onChange={setNext} />
              <Field label={words.confirm} secret value={again} onChange={setAgain} error={differs ? words.mismatch : undefined} />
              {short ? <Caption>{short}</Caption> : null}
            </>
          ) : (
            <Body>{t("appPassword.removeText")}</Body>
          )}
          {said ? <Body>{said}</Body> : null}
          <View style={styles.buttons}>
            <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={() => show(null)} />
            {form === "set" ? (
              <Button
                label={t("signin.tile.password.save")}
                labelKey="password.saveFirst"
                tone="accent"
                busy={busy}
                disabled={busy || next === "" || next !== again || (had && !current)}
                onPress={() => send(next)}
              />
            ) : (
              <Button
                label={t("password.remove")}
                labelKey="password.remove"
                busy={busy}
                disabled={busy || !current}
                onPress={() => send("")}
              />
            )}
          </View>
        </>
      )}
    </Section>
  );
}

function EncryptionSection({ appKey, onKey, hue }: { appKey: AppKey; onKey: (key: AppKey) => void; hue: number }) {
  const { t } = useT();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(0);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);

  const make = useCallback(() => {
    setBusy(true);
    setSaid("");
    api
      .newKeyCodes()
      .then((made) => {
        setCodes(made.codes);
        onKey({ ...appKey, codes: made.codes.length });
      })
      .catch((e: unknown) => setSaid(errorText(t, e)))
      .finally(() => setBusy(false));
  }, [appKey, onKey, t]);

  const list = codes?.join("\n") ?? "";
  return (
    <Section title={t("key.title")} hint={t("key.hint")} hue={hue}>
      <KeyBand appKey={appKey} />
      {appKey.sealed ? (
        <>
          <Pair
            label={t("signin.tile.twoFactor.codes")}
            hint={t("key.codesHint")}
            value={appKey.codes > 0 ? t("signin.tile.twoFactor.codesLeft", { count: appKey.codes }) : t("key.codesNone")}
          />
          <View style={styles.buttons}>
            {appKey.codes > 0 ? (
              <ConfirmButton label={t("signin.tile.twoFactor.newCodes")} labelKey="signIn.newCodes" verb="overwrite" onConfirm={make} />
            ) : (
              <Button label={t("key.codesNew")} labelKey="signIn.newCodes" busy={busy} disabled={busy} onPress={make} />
            )}
          </View>
        </>
      ) : null}
      {said ? <Body>{said}</Body> : null}
      <Sheet
        open={codes !== null}
        title={t("signin.tile.twoFactor.codes")}
        centred
        onClose={() => setCodes(null)}
        foot={
          <Button
            label={t("signin.tile.twoFactor.codesSaved")}
            labelKey="signIn.confirm"
            tone="accent"
            wide={false}
            onPress={() => setCodes(null)}
          />
        }
      >
        <Body>{t("key.codesText")}</Body>
        <Mono>{list}</Mono>
        <View style={styles.buttons}>
          <Button
            label={t("signin.tile.twoFactor.copyCodes")}
            labelKey="signIn.copy"
            confirm={copied}
            onPress={() => void engine.copy(list).then(() => setCopied((n) => n + 1))}
          />
          <Button
            label={t("info.download")}
            labelKey="info.download"
            onPress={() => void engine.saveText("arrowloop-codes.txt", `${list}\n`).catch((e: Error) => setSaid(e.message))}
          />
        </View>
      </Sheet>
    </Section>
  );
}

/** What the lock says about the key: a title and a line, on the accent's ground as on the backups card. */
function KeyBand({ appKey }: { appKey: AppKey }) {
  const { t } = useT();
  const { p, corners, accent, accentInk } = useTheme();
  const band = keyBand(appKey, appKey.sealed);
  return (
    <View style={[styles.band, { backgroundColor: mixHex(p.surface, band.warn ? p.warnSolid : accent, 0.12), ...corners.control }]}>
      <OnWell.Provider value>
        <View style={styles.bandHead}>
          <Glyph name={appKey.sealed ? "IconLock" : "IconUnlock"} color={band.warn ? p.warnInk : accentInk} size={22} />
          <Text style={[styles.bandTitle, { color: p.text }]}>{t(band.title)}</Text>
        </View>
        <Body>{t(band.line)}</Body>
      </OnWell.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  band: { gap: space.sm, padding: space.lg },
  bandHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  bandTitle: { flexShrink: 1, fontSize: text.section, fontWeight: "600" },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
