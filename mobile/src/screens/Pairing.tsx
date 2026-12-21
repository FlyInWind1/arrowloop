import { instanceKindOf, kindGlyphSvg } from "@glimstone/core/kindGlyph";
import {
  RELAY_RUN_COMMAND,
  relayAddressError,
  relayChecks,
  relayHidden,
  relayLimitLine,
  relayPlaintext,
  relayPlaintextNoticeKey,
  relayRoutes,
  relaySaid,
  relaySees,
  relaySetupSteps,
  relayState,
  relayViaBadges,
  relayWayLines,
  relayWayMark,
  relayWayTitle,
  relayWindowTitle,
  type RelayCardText,
} from "@glimstone/core/relayCard";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "@react-navigation/native";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Image, StyleSheet, Text, View } from "react-native";
import Svg, { Path, SvgXml } from "react-native-svg";
import { SettingsBack } from "../settingsNav";
import { ConnectionRow, MARK as MARK_SIZE } from "../connectionRow";
import { api, EngineError, type ConnectInfo, type GroupMember, type RelayChange, type RelayConfig, type RelayMode } from "../api";
import { QR } from "../donate";
import { engine } from "../engine";
import { Field, Refusal } from "../fields";
import { membershipRow } from "../fortressMembership";
import { fill, othersLine } from "../glimstone/fortressText";
import { fortressText } from "../glimstone/fortressTexts";
import { joinRefusalText } from "../glimstone/joinRefusal";
import { Glyph } from "../glyphs";
import { useT, type TranslationKey } from "../i18n";
import { Notice } from "../notice";
import { useEngineStream } from "../useEngine";
import { kindName, memberNote, pairStage, refusalText, seenAt, viaTone, type PairStage } from "../pairing";
import { checkPhrase, PHRASE_WORDS } from "../phraseWords";
import { memberRoutes, relayText, relayUsageShown } from "../../../web/src/lib/relayText";
import {
  fortressApps,
  fortressPermissions,
  leftNames,
  pairedWith,
  permissionOf,
  SELF,
  type FortressInfo,
} from "../../../web/src/lib/fortress";
import { contrastOn, softOn, space, text, TOUCH } from "../theme";
import { AxisLabel, Badge, Body, Button, Caption, Choice, ConfirmButton, Empty, InfoBubble, Meter, Mono, Page, Press, Row, Section, Sheet, SubCard, Title, Toggle, useConfirmWindow, useTheme, type Tone } from "../ui";

/** How long typing has to pause before a name or an address is saved. */
const SETTLE_MS = 800;

/**
 * Pairing, as on the web's tile and in BombVault and KnightLoader: three
 * numbered steps, the twelve words, who came with them, this phone and the
 * relay that carries the rest. The folders the others may reach stand with
 * the targets and the fortress under Integrations. The phone's own engine does
 * the pairing, and this screen only asks it. In a fortress its phrase is the
 * pairing's, so the phrase card shows and changes it.
 */
export function Pairing() {
  const { t } = useT();
  const [group, setGroup] = useState<ConnectInfo | null>(null);
  const [relay, setRelay] = useState<RelayConfig | null>(null);
  const [fortress, setFortress] = useState<FortressInfo | null>(null);
  const [error, setError] = useState(false);
  const [createdHere, setCreatedHere] = useState(false);
  // Counts the reads and the answers the cards hand up, so a read that was out
  // while a newer answer came back cannot put back the state from before.
  const asked = useRef(0);

  const load = useCallback(() => {
    const read = ++asked.current;
    // A fortress that cannot be read leaves the pairing cards standing.
    Promise.all([api.connect(), api.relay(), api.fortress().catch(() => null)]).then(
      ([g, r, f]) => {
        if (read !== asked.current) return;
        setGroup(g);
        setRelay(r);
        setFortress(f);
        setError(false);
      },
      () => read === asked.current && setError(true),
    );
  }, []);

  const takeGroup = useCallback((g: ConnectInfo) => {
    asked.current++;
    setGroup(g);
  }, []);

  // The engine says on its event stream when somebody comes, goes, waits or
  // is approved, or when the relay comes or goes. A stream that opens again
  // missed what happened while it was down, so the screen reads the group then.
  // The other apps of the fortress tell it nothing, so the screen reads it
  // again whenever it comes to the front.
  useFocusEffect(useCallback(() => load(), [load]));
  useEngineStream(
    true,
    (event) => {
      if (event.phase === "group") load();
    },
    load,
  );

  const stage = group ? pairStage(group, createdHere) : "unpaired";
  const inFortress = fortress?.joined === true;

  return (
    <Page>
      <SettingsBack />
      <Steps />
      {error ? (
        <Section title={t("settings.pairing")} hue={3}>
          <Refusal text={t("pairing.loadError")} />
        </Section>
      ) : null}
      {group ? (
        <>
          {fortress?.phrase ? (
            <FortressPhraseCard fortress={fortress} onRefresh={load} />
          ) : (
            <PhraseCard group={group} stage={stage} onCreatedHere={setCreatedHere} onGroup={takeGroup} onRefresh={load} />
          )}
          <GroupCard group={group} stage={stage} onRefresh={load} />
          <InstanceCard group={group} inFortress={inFortress} onGroup={takeGroup} onRefresh={load} />
          {relay ? (
            <RelayCard
              group={group}
              relay={relay}
              onRelay={(r) => {
                setRelay(r);
                load();
              }}
              onRefresh={load}
            />
          ) : null}
        </>
      ) : null}
    </Page>
  );
}

/**
 * The phrase card while the phone is in a fortress, whose phrase pairs it:
 * Show phrase and Change in one row. The words show behind the password where
 * the engine has one, else behind the phone's own lock. An instance that keeps
 * no phrase has nothing to show here.
 */
function FortressPhraseCard({ fortress, onRefresh }: { fortress: FortressInfo; onRefresh: () => void }) {
  const { t, lang } = useT();
  // GlimStone's change texts tell members out of reach that they need the new
  // phrase, but the kit lets them follow on the old one for 30 days.
  const text = {
    ...fortressText(lang),
    changeBody: t("fortress.changeBody"),
    changeAway: t("fortress.changeAway"),
  };
  // Which of the two the password field stands in front of.
  const [asking, setAsking] = useState<"show" | "change" | null>(null);
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState<{ phrase: string; code: string; left?: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);

  const app = { app: SELF.name };
  const refused = (e: unknown) => (e instanceof EngineError && e.status === 403 ? text.passwordWrong : refusalText(t, e));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSaid(null);
    try {
      await action();
    } catch (e) {
      setSaid({ text: refused(e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const reveal = (words: { phrase: string; code: string; left?: string[] }) => {
    setShown(words);
    setAsking(null);
    setPassword("");
    setCopied(false);
  };
  const show = (typed = "") => run(async () => reveal(await api.showFortressPhrase(typed)));
  const change = (typed = "") =>
    run(async () => {
      const r = await api.changeFortressPhrase(typed);
      reveal({ ...r, left: leftNames(r.left ?? [], (name, device) => fill(text.memberOn, { app: name, device })) });
      onRefresh();
    });

  async function unlocked(): Promise<boolean> {
    if (!(await engine.hasDeviceLock().catch(() => false))) return true;
    return engine.confirmDeviceLock(text.phraseTitle, text.phraseBody).catch(() => false);
  }

  function start(what: "show" | "change") {
    setSaid(null);
    if (fortress.passwordSet) {
      setAsking(what);
      setPassword("");
      return;
    }
    void unlocked().then((ok) => {
      if (ok) void (what === "show" ? show() : change());
    });
  }

  const askChange = () =>
    Alert.alert(text.changeTitle, `${text.changeBody}\n\n${text.changeAway}`, [
      { text: text.cancel, style: "cancel" },
      { text: text.changeConfirm, onPress: () => start("change") },
    ]);

  const copy = (phrase: string) =>
    void engine.copy(phrase).then(
      () => setCopied(true),
      () => {},
    );

  if (!fortress.phrase) return null;

  let body: ReactNode;
  let foot: ReactNode = null;
  if (asking) {
    body = (
      <>
        <Body>{fill(text.phrasePassword, app)}</Body>
        <Field label={fill(text.password, app)} value={password} secret onChange={setPassword} />
      </>
    );
    foot = (
      <>
        <Button
          label={text.cancel}
          labelKey="confirm.cancel"
          onPress={() => {
            setAsking(null);
            if (asking === "change") setSaid({ text: t("fortress.changeKept"), ok: true });
          }}
        />
        <Button
          label={asking === "show" ? text.unlock : text.changeConfirm}
          labelKey={asking === "show" ? "pairing.show" : "fortress.changePhrase"}
          tone="accent"
          busy={busy}
          disabled={password === ""}
          onPress={() => void (asking === "show" ? show(password) : change(password))}
        />
      </>
    );
  } else if (shown) {
    body = (
      <>
        <AxisLabel>{shown.left ? text.changedTitle : text.phraseTitle}</AxisLabel>
        <WordSlots words={shown.phrase.split(/\s+/)} code={shown.code} />
        <Caption>{text.scanHint}</Caption>
        {shown.left && shown.left.length > 0 ? <Body>{t("fortress.changedLeft", { devices: shown.left.join(", ") })}</Body> : null}
      </>
    );
    foot = (
      <>
        <Button label={text.close} labelKey="common.close" glyph="IconClose" onPress={() => setShown(null)} />
        <Button
          label={copied ? text.copied : text.copy}
          labelKey={copied ? "common.copied" : "common.copy"}
          glyph={copied ? "IconCheck" : "IconCopy"}
          onPress={() => copy(shown.phrase)}
        />
      </>
    );
  } else {
    body = (
      <Row
        label={text.phraseTitle}
        hint={text.changePhraseAbout}
        control={
          <View style={[styles.actions, styles.end, styles.shrink]}>
            <Button label={text.showPhrase} labelKey="pairing.show" glyph="IconEye" disabled={busy} onPress={() => start("show")} />
            <Button label={text.change} labelKey="fortress.changePhrase" glyph="IconRefresh" disabled={busy} onPress={askChange} />
          </View>
        }
      />
    );
  }

  return (
    <Section title={t("pairing.phraseTitle")} hint={t("pairing.phraseHint")} hue={3}>
      {said && said.ok ? <Said>{said.text}</Said> : null}
      {body}
      {said && !said.ok ? <Refusal text={said.text} /> : null}
      {foot ? <View style={[styles.actions, styles.end]}>{foot}</View> : null}
    </Section>
  );
}

/** Three numbered cards before any button does anything. */
function Steps() {
  const { t } = useT();
  const { p } = useTheme();
  const steps: { title: string; body: ReactNode }[] = [
    { title: t("pairing.step1Title"), body: t("pairing.step1Body") },
    { title: t("pairing.step2Title"), body: emphasize(t("pairing.step2Body", { button: MARK }), t("pairing.enter"), p.text) },
    { title: t("pairing.step3Title"), body: t("pairing.step3Body") },
  ];
  return (
    <>
      {steps.map((s, i) => (
        <Section key={i} step={i + 1} title={s.title} hue={i}>
          <Body>{s.body}</Body>
        </Section>
      ))}
    </>
  );
}

// Stands where a sentence names a button, so the name can go in bold.
const MARK = "⁣";

/** The sentence with its MARK replaced by a bold `what`. */
function emphasize(said: string, what: string, ink: string): ReactNode {
  const [before, after = ""] = said.split(MARK);
  return (
    <>
      {before}
      <Text style={[styles.strong, { color: ink }]}>{what}</Text>
      {after}
    </>
  );
}

/**
 * The twelve words. Outside a group it offers to make a phrase or to enter
 * one. A phrase made here stays on the card with the way to the button on the
 * other instance. Inside a group it shows the words again and leaves.
 */
function PhraseCard({
  group,
  stage,
  onCreatedHere,
  onGroup,
  onRefresh,
}: {
  group: ConnectInfo;
  stage: PairStage;
  onCreatedHere: (made: boolean) => void;
  onGroup: (g: ConnectInfo) => void;
  onRefresh: () => void;
}) {
  const { t } = useT();
  const [shown, setShown] = useState<{ phrase: string; code: string } | null>(null);
  const [entering, setEntering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean } | null>(null);

  // Words shown here belong to the group they were shown for. The desktop or
  // the web can leave it, and the poll is the only sign.
  const wasActive = useRef(group.active);
  useEffect(() => {
    if (wasActive.current && !group.active) {
      setShown(null);
      onCreatedHere(false);
      setSaid(null);
    }
    wasActive.current = group.active;
  }, [group.active, onCreatedHere]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSaid(null);
    try {
      await action();
    } catch (e) {
      setSaid({ text: refusalText(t, e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const create = () =>
    run(async () => {
      const made = await api.makePhrase();
      setShown({ phrase: made.phrase, code: made.code });
      setCopied(false);
      onCreatedHere(true);
      onGroup(made.info);
    });

  const reveal = () =>
    run(async () => {
      setShown(await api.revealPhrase());
      setCopied(false);
    });

  const quit = (then: () => void = () => {}) =>
    run(async () => {
      await api.leaveGroup();
      setShown(null);
      onCreatedHere(false);
      then();
      onRefresh();
    });

  const leave = () =>
    Alert.alert(t("pairing.leaveTitle"), t("pairing.leaveStakes"), [
      { text: t("confirm.cancel"), style: "cancel" },
      { text: t("pairing.leave"), onPress: () => void quit() },
    ]);

  const copy = (phrase: string) =>
    void engine.copy(phrase).then(
      () => setCopied(true),
      () => {},
    );

  let body: ReactNode;
  let foot: ReactNode = null;
  if (entering) {
    const tip = t("pairing.enterTip", { path: [t("nav.settings"), t("settings.pairing"), t("pairing.show")].join(", ") });
    body = (
      <PhraseEntry
        label={t("pairing.enterLabel")}
        hint={tip}
        join={{ label: t("pairing.join"), key: "pairing.join" }}
        onBack={() => setEntering(false)}
        onJoin={async (phrase) => {
          try {
            const g = await api.joinGroup(phrase);
            setEntering(false);
            setSaid({ text: t("pairing.joined"), ok: true });
            onGroup(g);
            return null;
          } catch (e) {
            return refusalText(t, e);
          }
        }}
      />
    );
  } else if (stage === "unpaired") {
    body = (
      <>
        <Way glyph="IconAdd" title={t("pairing.create")} sub={t("pairing.createSub")} disabled={busy} onPress={() => void create()} />
        <Way glyph="IconPencil" title={t("pairing.enter")} sub={t("pairing.enterSub")} onPress={() => setEntering(true)} />
        <Body>{t("pairing.relayFromHere")}</Body>
      </>
    );
  } else if (shown) {
    body = (
      <>
        <View style={styles.line}>
          <View style={styles.grow}>
            <AxisLabel>{t("pairing.wordsLabel")}</AxisLabel>
          </View>
          <InfoBubble tip={t("pairing.wordsTip")} />
        </View>
        <WordSlots words={shown.phrase.split(/\s+/)} code={shown.code} />
        <Caption>{t("pairing.qrCaption")}</Caption>
        {stage === "new" ? <NextStep /> : null}
      </>
    );
    foot = (
      <>
        <Button label={t("common.close")} labelKey="common.close" glyph="IconClose" onPress={() => setShown(null)} />
        <Button
          label={copied ? t("common.copied") : t("common.copy")}
          labelKey={copied ? "common.copied" : "common.copy"}
          glyph={copied ? "IconCheck" : "IconCopy"}
          onPress={() => copy(shown.phrase)}
        />
      </>
    );
  } else {
    const lead: TranslationKey = stage === "alone" ? "pairing.aloneLead" : stage === "paired" ? "pairing.pairedLead" : "pairing.searchingLead";
    body =
      stage === "new" ? (
        <>
          <View style={[styles.line, styles.end]}>
            <Caption>{t("pairing.notFirst")}</Caption>
            <Button
              label={t("pairing.enter")}
              labelKey="pairing.enter"
              glyph="IconPencil"
              disabled={busy}
              onPress={() => void quit(() => setEntering(true))}
            />
          </View>
          <NextStep />
        </>
      ) : (
        <Body>{t(lead)}</Body>
      );
    foot = (
      <>
        <Button label={t("pairing.show")} labelKey="pairing.show" glyph="IconEye" disabled={busy} onPress={() => void reveal()} />
        <Button label={t("pairing.leave")} labelKey="pairing.leave" glyph="IconSignOut" disabled={busy} onPress={leave} />
      </>
    );
  }

  return (
    <Section title={t("pairing.phraseTitle")} hint={t("pairing.phraseHint")} hue={3}>
      {said && said.ok ? <Said>{said.text}</Said> : null}
      {body}
      {said && !said.ok ? <Refusal text={said.text} /> : null}
      {foot ? <View style={[styles.actions, styles.end]}>{foot}</View> : null}
    </Section>
  );
}

/** A result that went through, on a faint wash of the ok colour. */
function Said({ children }: { children: ReactNode }) {
  const { p, corners } = useTheme();
  return (
    <View style={[styles.note, { backgroundColor: softOn(p.okInk), ...corners.control }]}>
      <Text style={[styles.noteText, { color: p.text }]}>{children}</Text>
    </View>
  );
}

/** One of two ways forward, as a tile large enough to say what happens after it. */
function Way({
  glyph,
  title,
  sub,
  disabled = false,
  onPress,
}: {
  glyph: string;
  title: string;
  sub: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { p, corners, accent } = useTheme();
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      android_ripple={{ color: p.hover }}
      style={[styles.way, { backgroundColor: p.surface2, ...corners.control }, disabled ? styles.dimmed : null]}
    >
      <View style={[styles.wayMark, { backgroundColor: accent, ...corners.control }]}>
        <Glyph name={glyph} color={contrastOn(accent)} size={20} />
      </View>
      <View style={styles.grow}>
        <Text style={[styles.strong, { color: p.text }]}>{title}</Text>
        <Body>{sub}</Body>
      </View>
    </Press>
  );
}

/** The button to press on the other instance, along the path to it, on the accent's faint wash. */
function NextStep() {
  const { t } = useT();
  const { p, corners, accent } = useTheme();
  const path = [t("nav.settings"), t("settings.pairing"), t("pairing.enter")];
  return (
    <View style={[styles.next, { backgroundColor: softOn(accent), ...corners.control }]}>
      <View style={[styles.nextMark, { backgroundColor: accent }]}>
        <Svg width={14} height={14} viewBox="0 0 20 20" fill="none" stroke={contrastOn(accent)} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M3.8 10h11.9M11.3 5.6 15.7 10l-4.4 4.4" />
        </Svg>
      </View>
      <View style={styles.grow}>
        <Text style={[styles.strong, { color: p.text }]}>{t("pairing.nextTitle")}</Text>
        <Body>
          <Text style={[styles.strong, { color: p.text }]}>{path.join(" › ")}</Text> {t("pairing.nextTail")}
        </Body>
      </View>
    </View>
  );
}

/**
 * The twelve words in numbered tiles, the same wherever they appear: shown to
 * be read out, or filling as somebody types them. With a code, the QR code
 * stands under them.
 */
function WordSlots({ words, unknown = [], code }: { words: string[]; unknown?: number[]; code?: string }) {
  const { p, corners } = useTheme();
  const bad = new Set(unknown);
  return (
    <>
      <View style={styles.slots}>
        {Array.from({ length: PHRASE_WORDS }, (_, i) => {
          const w = words[i];
          const ink = w === undefined ? p.textMuted : bad.has(i) ? p.failInk : p.text;
          // An empty slot is sunk to the page's shade rather than outlined.
          const ground = w === undefined ? p.background : bad.has(i) ? softOn(p.failInk, 0.18) : p.surface2;
          return (
            <View key={i} style={[styles.slot, { backgroundColor: ground, ...corners.control }]}>
              <Text style={[styles.slotNumber, { color: p.textMuted }]}>{i + 1}</Text>
              <Text style={[styles.slotWord, { color: ink }]} numberOfLines={1}>
                {w ?? "·"}
              </Text>
            </View>
          );
        })}
      </View>
      {code ? (
        <View style={styles.qr}>
          <QR value={code} size={168} />
        </View>
      ) : null}
    </>
  );
}

/**
 * Takes the twelve words of another instance. It reads a paste with line
 * breaks, list numbers and commas, fills the slots as the words arrive and
 * names an unknown word with its place before anything is sent. The button
 * waits for twelve known words, and whether they belong together only the
 * engine can say. `onJoin` answers with the reason it was refused, if it was.
 */
function PhraseEntry({
  label,
  hint,
  join,
  onBack,
  onJoin,
}: {
  /** What the words are, which differs between the group and the fortress. */
  label: string;
  hint: string;
  join: { label: string; key: string };
  onBack: () => void;
  onJoin: (phrase: string) => Promise<string | null>;
}) {
  const { t } = useT();
  const { p } = useTheme();
  const [typed, setTyped] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { words, unknown, complete } = checkPhrase(typed);
  const first = unknown[0];

  let problem = refusal;
  if (!problem && first !== undefined) problem = t("pairing.errUnknownWord", { position: first + 1, word: words[first] ?? "" });
  if (!problem && words.length > PHRASE_WORDS) problem = t("pairing.errWordCount", { count: words.length });

  async function pair() {
    setBusy(true);
    setRefusal(await onJoin(words.join(" ")));
    setBusy(false);
  }

  return (
    <>
      <Field
        label={label}
        hint={hint}
        value={typed}
        multiline
        placeholder={t("pairing.enterPlaceholder")}
        onChange={(next) => {
          setTyped(next);
          setRefusal(null);
        }}
      />
      <Text style={[styles.count, { color: complete ? p.okInk : p.textMuted }]} accessibilityLiveRegion="polite">
        {t("pairing.wordCount", { n: words.length })}
      </Text>
      <WordSlots words={words} unknown={unknown} />
      {problem ? <Refusal text={problem} /> : null}
      <View style={[styles.actions, styles.end]}>
        <Button label={t("preview.back")} labelKey="preview.back" onPress={onBack} />
        <Button
          label={join.label}
          labelKey={join.key}
          glyph="IconLink"
          tone="accent"
          busy={busy}
          disabled={!complete}
          onPress={() => void pair()}
        />
      </View>
    </>
  );
}

const DEVICE_GLYPH: Record<string, string> = { phone: "IconPhone", pc: "IconApp", laptop: "IconLaptop" };

/**
 * The fortress on the Integrations tile, with the group it takes along on
 * joining. An engine that cannot pair answers neither, and then the card stays
 * away. The other apps tell the engine nothing, so the card reads again
 * whenever the settings come to the front.
 */
export function FortressSection({ hue }: { hue: number }) {
  const [fortress, setFortress] = useState<FortressInfo | null>(null);
  const [group, setGroup] = useState<ConnectInfo | null>(null);
  // A read that was out while a join or a leave came back cannot put back the
  // fortress from before.
  const asked = useRef(0);

  const load = useCallback(() => {
    const read = ++asked.current;
    Promise.all([api.fortress(), api.connect().catch(() => null)]).then(
      ([f, g]) => {
        if (read !== asked.current) return;
        setFortress(f);
        setGroup(g);
      },
      () => read === asked.current && setFortress(null),
    );
  }, []);

  const take = useCallback((f: FortressInfo) => {
    asked.current++;
    setFortress(f);
  }, []);

  useFocusEffect(useCallback(() => load(), [load]));

  if (!fortress) return null;
  return <FortressCard fortress={fortress} pairedWith={group ? pairedWith(group) : []} hue={hue} onFortress={take} onRefresh={load} />;
}

const SHOW_OTHERS = "fortress-others";

/** Whether this phone shows the other apps of the fortress, which GlimStone keeps per device. */
function useShowOthers(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(SHOW_OTHERS).then(
      (stored) => live && setOn(stored === "1"),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const store = (next: boolean) => {
    setOn(next);
    void AsyncStorage.setItem(SHOW_OTHERS, next ? "1" : "0").catch(() => {});
  };
  return [on, store];
}

/**
 * The fortress, as on the web: outside one, the twelve words join it; inside,
 * how ArrowLoop stands with stepping out, or leaving a fortress it joined with
 * words of its own, and the switch for the other apps as two rows of one card.
 * Stepped out, the card says so and Rejoin brings it back. With the
 * switch on, a card for each other app and one for the permissions that
 * involve ArrowLoop follow. Every switch saves as it flips. Once a member says
 * the phrase changed and nobody in reach hands the new one over, it asks for
 * the new words. The phrase itself shows and changes on the Pairing screen.
 */
function FortressCard({
  fortress,
  pairedWith: paired,
  hue,
  onFortress,
  onRefresh,
}: {
  fortress: FortressInfo;
  /** The instances whose pairing comes along on joining and ends on leaving. */
  pairedWith: string[];
  hue: number;
  onFortress: (f: FortressInfo) => void;
  /** Reads the group again, which joining, leaving and stepping out change as well. */
  onRefresh: () => void;
}) {
  const { t, lang } = useT();
  const { p } = useTheme();
  const text = fortressText(lang);
  const [entering, setEntering] = useState(false);
  // The new words of a phrase change this instance missed.
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean; more?: string } | null>(null);
  const [showOthers, setShowOthers] = useShowOthers();

  const app = { app: SELF.name };
  const devices = paired.join(", ");

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSaid(null);
    try {
      await action();
    } catch (e) {
      setSaid({ text: refusalText(t, e), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const move = (call: () => Promise<FortressInfo>) =>
    void run(async () => {
      onFortress(await call());
      onRefresh();
    });

  const leave = () =>
    Alert.alert(
      text.leaveTitle,
      [fill(text.leaveBody, app), paired.length > 0 ? fill(text.leavePairing, { devices }) : "", text.leaveBack].filter(Boolean).join("\n\n"),
      [
        { text: text.cancel, style: "cancel" },
        {
          text: text.leaveConfirm,
          // Not "destructive": GlimStone paints no delete red, dialogs included.
          onPress: () => move(api.leaveFortress),
        },
      ],
    );

  const row = membershipRow(fortress, text, {
    leave,
    stepOut: () => move(api.stepOutOfFortress),
    rejoin: () => move(api.rejoinFortress),
  });
  const membership = row ? (
    <Row
      label={row.label}
      hint={row.hint}
      control={
        <View style={[styles.line, styles.end]}>
          {row.badge ? <Badge label={row.badge.label} tone={row.badge.tone} /> : null}
          {row.button.ask ? (
            <ConfirmButton label={row.button.label} labelKey={row.button.labelKey} question={row.button.ask} onConfirm={row.button.onPress} />
          ) : (
            <Button label={row.button.label} labelKey={row.button.labelKey} disabled={busy} onPress={row.button.onPress} />
          )}
        </View>
      }
    />
  ) : null;

  async function join(phrase: string): Promise<string | null> {
    try {
      onFortress(await api.joinFortress(phrase));
      setEntering(false);
      setSaid({ text: fill(text.joinedTitle, app), ok: true, more: paired.length > 0 ? fill(text.joinedMoved, { devices }) : undefined });
      onRefresh();
      return null;
    } catch (e) {
      return joinRefused(e);
    }
  }

  async function follow(phrase: string): Promise<string | null> {
    try {
      onFortress(await api.joinFortress(phrase));
      setFollowing(false);
      onRefresh();
      return null;
    } catch (e) {
      return joinRefused(e);
    }
  }

  const joinRefused = (e: unknown) => {
    if (e instanceof EngineError && e.code === "closedUntilNewPhrase") return joinRefusalText(text, e.code);
    return e instanceof EngineError && e.code === "inFortress" ? t("fortress.inFortress") : refusalText(t, e);
  };

  const flip = (id: string, on: boolean) => {
    setSaid(null);
    api.setFortressPermission(permissionOf(id, on)).then(onFortress, (e: unknown) => setSaid({ text: refusalText(t, e), ok: false }));
  };

  let body: ReactNode;
  let foot: ReactNode = null;
  let about = text.about;
  let others: ReactNode = null;
  if (fortress.steppedOut) {
    about = fill(text.steppedOutHint, app);
    body = (
      <>
        <Empty nested glyph="IconLink" title={text.steppedOutTitle} />
        {membership}
      </>
    );
  } else if (!fortress.joined) {
    body = entering ? (
      <>
        {paired.length > 0 ? <Body>{fill(text.moves, { ...app, devices })}</Body> : null}
        <PhraseEntry label={text.phraseTitle} hint={t("fortress.phraseWhere")} join={{ label: text.join, key: "pairing.join" }} onBack={() => setEntering(false)} onJoin={join} />
      </>
    ) : (
      <Empty nested glyph="IconLink" title={fortress.removedHere ? text.removedHereTitle : text.outTitle} />
    );
    // Outside a fortress the card is an empty one, with what joining brings in its (i).
    if (!entering) {
      about = fortress.removedHere ? fill(text.removedHereHint, app) : t("fortress.outBody", { app: SELF.name });
      foot = <Button label={text.joinTitle} labelKey="pairing.join" onPress={() => setEntering(true)} />;
    }
  } else if (following) {
    body = (
      <PhraseEntry
        label={text.changedTitle}
        hint={fill(text.phraseMoved, app)}
        join={{ label: text.join, key: "pairing.join" }}
        onBack={() => setFollowing(false)}
        onJoin={follow}
      />
    );
  } else {
    const apps = fortressApps(fortress.members, (unix) => seenAt(lang, unix));
    body = (
      <>
        {fortress.phraseChanged ? (
          <>
            <Text style={[styles.strong, { color: p.text }]}>{text.changedTitle}</Text>
            <Body>{fill(text.phraseMoved, app)}</Body>
            <View style={[styles.actions, styles.end]}>
              <Button label={text.enterPhrase} labelKey="pairing.join" tone="accent" disabled={busy} onPress={() => setFollowing(true)} />
            </View>
          </>
        ) : null}
        {membership}
        <View style={[styles.rule, { borderTopColor: p.border }]}>
          <Toggle label={text.showOthers} hint={text.about} value={showOthers} onChange={setShowOthers} />
          <Caption>{othersLine(text, lang, apps)}</Caption>
        </View>
      </>
    );
    if (showOthers) {
      const permissions = fortressPermissions(fortress.permissions, fortress.members, t);
      others = (
        <>
          {apps.map((a, i) => (
            <Section key={a.id} title={a.name} hue={hue + 1 + i}>
              {a.instances.map((inst, j) => (
                <Member
                  key={inst.id}
                  divided={j > 0}
                  glyph={DEVICE_GLYPH[inst.deviceKind] ?? "IconServer"}
                  name={inst.device}
                  mark={inst.form ? (text.forms[inst.form as keyof typeof text.forms] ?? inst.form) : undefined}
                  note={inst.lastSeen ? fill(text.lastSeen, { time: inst.lastSeen }) : undefined}
                >
                  <Badge label={inst.presence === "connected" ? text.connected : text.away} tone={inst.presence === "connected" ? "ok" : "neutral"} />
                  {inst.relay ? <Badge label={text.viaRelay} /> : null}
                </Member>
              ))}
            </Section>
          ))}
          <Section title={text.permissions} hint={text.permissionsAbout} hue={hue + 1 + apps.length}>
            {permissions.length === 0 ? <Caption>{text.noPermissions}</Caption> : null}
            {permissions.map((perm) => (
              <Toggle key={perm.id} label={perm.title} hint={perm.detail} value={perm.on} onChange={(on) => flip(perm.id, on)} />
            ))}
          </Section>
        </>
      );
    }
  }

  return (
    <>
      <Section title={t("fortress.title")} hint={about} hue={hue}>
        {said && said.ok ? (
          <Said>
            {said.text}
            {said.more ? `\n${said.more}` : null}
          </Said>
        ) : null}
        {body}
        {said && !said.ok ? <Refusal text={said.text} /> : null}
        {foot ? <View style={[styles.actions, styles.end]}>{foot}</View> : null}
      </Section>
      {others}
    </>
  );
}

/** The badge each stage shows on this phone's row once there is a group. */
const STAGE_BADGE: Record<Exclude<PairStage, "unpaired" | "paired">, { tone: Tone; key: TranslationKey }> = {
  new: { tone: "accent", key: "pairing.stateNew" },
  searching: { tone: "neutral", key: "pairing.stateSearching" },
  gone: { tone: "neutral", key: "pairing.stateSearching" },
  alone: { tone: "warn", key: "pairing.stateAlone" },
};

const LOGO = require("../../assets/icon.png");

/**
 * Who is in the group: the instances that wait for approval, those that did
 * not follow into the fortress, this phone with where it stands, the others
 * that are there and the approved ones that are away, each with the button
 * that takes it out.
 */
function GroupCard({ group, stage, onRefresh }: { group: ConnectInfo; stage: PairStage; onRefresh: () => void }) {
  const { t, lang } = useT();
  const { p, corners, accentContrast } = useTheme();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const confirm = useConfirmWindow();
  // The relay card's words, so a row names a route as the card does.
  const words = useMemo(() => relayText(t), [t]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setRefusal(null);
    try {
      await action();
      onRefresh();
    } catch (e) {
      setRefusal(refusalText(t, e));
    } finally {
      setBusy(false);
    }
  }

  const ask = (kind: "refuse" | "remove", id: string, who: string) => {
    const refuse = kind === "refuse";
    confirm.ask({
      title: refuse ? t("pairing.refuseTitle", { name: who }) : t("pairing.removeTitle", { name: who }),
      message: refuse ? t("pairing.refuseConfirm", { name: who }) : t("pairing.removeConfirm", { name: who }),
      confirmLabel: refuse ? t("pairing.refuse") : t("pairing.remove"),
      confirmLabelKey: refuse ? "pairing.refuse" : "pairing.remove",
      glyph: refuse ? "IconClose" : "IconKeyRevoke",
      // As on the web, turning a request away asks once and removing a member twice.
      verb: refuse ? undefined : "remove",
      onConfirm: () => void run(() => (refuse ? api.refuseMember(id) : api.removeMember(id))),
    });
  };

  const shownName = (n: string) => n || t("pairing.thisInstance");
  const remove = (id: string, who: string) => (
    <Button
      label={t("pairing.remove")}
      labelKey="pairing.remove"
      glyph="IconKeyRevoke"
      glyphOnly
      inWell
      wide={false}
      disabled={busy}
      onPress={() => ask("remove", id, who)}
    />
  );
  // The rings take the tile's ink, since the gold of the drawing would vanish on the default yellow accent.
  const logo = <Image source={LOGO} style={[styles.logo, { tintColor: accentContrast }]} accessibilityIgnoresInvertColors />;
  // The tile shows where an instance runs, and the logo where it named no kind.
  const markOf = (deployment: string | undefined) => {
    const kind = instanceKindOf(deployment ?? "");
    return kind ? <SvgXml xml={kindGlyphSvg(kind, MARK_SIZE)} width={MARK_SIZE} height={MARK_SIZE} color={accentContrast} /> : logo;
  };
  const routeBadge = (m: GroupMember) => {
    const [via] = relayViaBadges(memberRoutes([m]), words);
    return via ? <Badge label={via.word} tone={viaTone(via.tone)} inRow /> : null;
  };
  // Being in the list already says an instance is paired, so the line under its
  // name holds its kind and only what is amiss.
  const stateLine = (deployment: string | undefined, amiss?: ReactNode) => {
    const kind = kindName(t, deployment ?? "");
    if (!kind && !amiss) return null;
    return (
      <View style={styles.line}>
        {kind ? <Badge label={kind} /> : null}
        {amiss}
      </View>
    );
  };
  const badge = stage !== "unpaired" && stage !== "paired" ? STAGE_BADGE[stage] : null;

  return (
    <Section title={t("nav.instances")} hint={t("pairing.groupHint")} hue={4}>
      {group.awaiting ? (
        <View accessibilityRole="alert" style={[styles.note, { backgroundColor: softOn(p.warnInk), ...corners.control }]}>
          <Text style={[styles.noteText, { color: p.text }]}>{t("pairing.awaiting")}</Text>
        </View>
      ) : null}

      {group.pending.length > 0 ? (
        <SubCard title={t("pairing.pendingTitle")} hint={t("pairing.pendingTip")}>
          {group.pending.map((m) => (
            <ConnectionRow
              key={m.id}
              name={shownName(m.name)}
              mark={markOf(group.members.find((other) => other.id === m.id)?.deployment)}
              actions={
                <>
                  <Button
                    label={t("pairing.refuse")}
                    labelKey="pairing.refuse"
                    glyph="IconClose"
                    glyphOnly
                    inWell
                    wide={false}
                    disabled={busy}
                    onPress={() => ask("refuse", m.id, shownName(m.name))}
                  />
                  <Button
                    label={t("pairing.approve")}
                    labelKey="pairing.approve"
                    glyph="IconConfirm"
                    glyphOnly
                    inWell
                    wide={false}
                    disabled={busy}
                    onPress={() => void run(() => api.approveMember(m.id))}
                  />
                </>
              }
            >
              {stateLine(group.members.find((other) => other.id === m.id)?.deployment)}
              <Caption>{t("pairing.fingerprint", { fingerprint: m.fingerprint })}</Caption>
            </ConnectionRow>
          ))}
        </SubCard>
      ) : null}

      {group.behind.length > 0 ? (
        <SubCard title={t("pairing.behindTitle")} hint={t("pairing.behindTip")}>
          {group.behind.map((m) => (
            <ConnectionRow key={m.id} name={m.name || m.id} mark={markOf(m.deployment)} actions={remove(m.id, m.name)}>
              {stateLine(m.deployment)}
            </ConnectionRow>
          ))}
        </SubCard>
      ) : null}

      <ConnectionRow name={shownName(group.name)} mark={markOf(group.deployment)} badges={<Badge label={t("pairing.thisInstance")} inRow />}>
        {stateLine(group.deployment, badge ? <Badge label={t(badge.key)} tone={badge.tone} /> : null)}
      </ConnectionRow>
      {group.members.map((m) => {
        const note = memberNote(t, m);
        return (
          <ConnectionRow key={m.id} name={m.name || m.id} mark={markOf(m.deployment)} badges={routeBadge(m)} actions={remove(m.id, m.name)}>
            {stateLine(
              m.deployment,
              m.approved ? null : <Badge label={t(m.reached ? "pairing.pendingTitle" : "pairing.notReached")} tone="warn" />,
            )}
            {note ? <Caption>{note}</Caption> : null}
          </ConnectionRow>
        );
      })}
      {group.away.map((m) => (
        <ConnectionRow key={m.id} name={m.name || m.id} mark={markOf(m.deployment)} actions={remove(m.id, m.name)}>
          {stateLine(m.deployment, <Badge label={t("pairing.notReachable")} />)}
          {m.lastSeen > 0 ? <Caption>{t("pairing.lastSeen", { time: seenAt(lang, m.lastSeen) })}</Caption> : null}
        </ConnectionRow>
      ))}
      {stage === "new" ? <WaitRow text={t("pairing.waitNext")} /> : null}
      {stage === "searching" || stage === "alone" || stage === "gone" ? <WaitRow text={t("pairing.searching")} /> : null}
      {refusal ? <Refusal text={refusal} /> : null}
      {confirm.window}
    </Section>
  );
}

/**
 * One instance of an app in the fortress: the glyph of its device, its name
 * with what it is and a line under it, and how it stands.
 */
function Member({
  divided,
  glyph,
  name,
  mark,
  note,
  children,
}: {
  /** A line above it, between it and the one before. */
  divided: boolean;
  glyph: string;
  name: string;
  mark?: string;
  note?: string;
  children?: ReactNode;
}) {
  const { p, accentInk } = useTheme();
  return (
    <View style={[styles.box, divided ? [styles.rule, { borderTopColor: p.border }] : null]}>
      <View style={styles.who}>
        <Glyph name={glyph} color={accentInk} size={18} />
        <View style={styles.grow}>
          <View style={styles.line}>
            <Text style={[styles.strong, styles.grow, { color: p.text }]}>{name}</Text>
            {mark ? <Text style={[styles.mark, { color: p.textSub }]}>{mark}</Text> : null}
          </View>
          {note ? <Caption>{note}</Caption> : null}
        </View>
      </View>
      {children ? <View style={[styles.actions, styles.end, styles.center]}>{children}</View> : null}
    </View>
  );
}

/** A line under the group that says it is still waiting. */
function WaitRow({ text: said }: { text: string }) {
  const { p, accentInk } = useTheme();
  return (
    <View style={[styles.line, styles.member, { borderTopColor: p.border }]}>
      <View style={styles.line}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={[styles.waitDot, { backgroundColor: accentInk }]} />
        ))}
      </View>
      <Caption>{said}</Caption>
    </View>
  );
}

/**
 * This phone as the others see it: the name it goes by, saved on its own once
 * typing pauses, and the key to compare when it waits for approval. In a
 * fortress the name goes to the fortress, which tells the other apps as well.
 */
function InstanceCard({
  group,
  inFortress,
  onGroup,
  onRefresh,
}: {
  group: ConnectInfo;
  inFortress: boolean;
  onGroup: (g: ConnectInfo) => void;
  onRefresh: () => void;
}) {
  const { t } = useT();
  const [name, setName] = useState(group.name);
  const [refusal, setRefusal] = useState<string | null>(null);
  const typing = useRef(false);
  // Counts keystrokes, so only the save of the last one ends the typing.
  const edits = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The screen reads the group again whenever it changes, which must not undo what is being typed.
  useEffect(() => {
    if (!typing.current) setName(group.name);
  }, [group.name]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function type(next: string) {
    const edit = ++edits.current;
    typing.current = true;
    setName(next);
    setRefusal(null);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const saved = inFortress ? api.nameInFortress(next).then(onRefresh) : api.renameInstance(next).then(onGroup);
      saved
        .catch((e: unknown) => setRefusal(refusalText(t, e)))
        .finally(() => {
          if (edit === edits.current) typing.current = false;
        });
    }, SETTLE_MS);
  }

  return (
    <Section title={t("pairing.thisInstance")} hue={5}>
      <Field label={t("pairing.nameLabel")} hint={t("pairing.nameHint")} value={name} onChange={type} />
      {refusal ? <Refusal text={refusal} /> : null}
      {group.fingerprint ? (
        <View style={styles.line}>
          <View style={styles.grow}>
            <Caption>{t("pairing.ownKey", { fingerprint: group.fingerprint })}</Caption>
          </View>
          <InfoBubble tip={t("pairing.ownKeyTip")} />
        </View>
      ) : null}
    </Section>
  );
}

const CLOUD = "M5.4 16.5h9.2a3.9 3.9 0 0 0 .6-7.8A5.4 5.4 0 0 0 4.9 7.3a4.6 4.6 0 0 0 .5 9.2z";

/** A relay route as a filled glyph, as the web's selector draws it. */
function RouteMark({ mode, ink }: { mode: RelayMode; ink: string }) {
  if (mode === "own") {
    return (
      <Svg width={18} height={18} viewBox="0 0 20 20" fill={ink}>
        <Path d="M10 2.4 2.3 9.2c-.5.4-.2 1.2.5 1.2h1.6V17a1 1 0 0 0 1 1h3.1v-4.6h3V18h3.1a1 1 0 0 0 1-1v-6.6h1.6c.7 0 1-.8.5-1.2z" />
      </Svg>
    );
  }
  return (
    <Svg width={18} height={18} viewBox="0 0 20 20" fill={ink}>
      <Path d={CLOUD} />
    </Svg>
  );
}

const MODES: RelayMode[] = ["project", "own"];

/**
 * Which relay carries the group when its members cannot reach each other
 * directly: ParleyPort or a self-hosted one. A phone is reached by nobody, so
 * it never serves the relay itself, and the engine follows an instance of the
 * group that does. Every control saves on its own.
 */
function RelayCard({
  group,
  relay,
  onRelay,
  onRefresh,
}: {
  group: ConnectInfo;
  relay: RelayConfig;
  onRelay: (r: RelayConfig) => void;
  onRefresh: () => void;
}) {
  const { t, lang } = useT();
  const [mode, setMode] = useState<RelayMode>(relay.mode);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const save = (change: RelayChange) => api.saveRelay(change).then(onRelay);
  const address = useTyped(relay.relayUrl, (relayUrl) => save({ relayUrl }));
  const proxy = useTyped(relay.relayProxy ?? "", (relayProxy) => save({ relayProxy }));
  const words = useMemo(() => relayText(t, relay.follows), [t, relay.follows]);
  const routes = useMemo(() => memberRoutes(group.members), [group.members]);
  const usage = relayUsageShown(relay);

  // The screen reads the relay again whenever the group changes, which must not undo what is picked.
  useEffect(() => setMode(relay.mode), [relay.mode]);

  function pick(next: RelayMode) {
    if (next === mode) return;
    const before = mode;
    setMode(next);
    setRefusal(null);
    api.saveRelay({ mode: next }).then(onRelay, (e: unknown) => {
      setMode(before);
      setRefusal(refusalText(t, e));
    });
  }

  const state = relayState({ form: mode, connected: relay.connected, grouped: group.active, address: address.value }, words);
  const said = relaySaid(mode, state.status, address.value, words);
  // A followed relay has no limit of ParleyPort's, as GlimStone's card counts it.
  const limit = relayLimitLine(relay.follows ? "instance" : mode, routes, usage, words, lang);
  const addressNote = relayAddressError(address.value, address.error, words);
  const badges = (
    <View style={[styles.line, styles.end]}>
      {relayViaBadges(routes, words).map((via) => (
        <Badge key={via.route} label={via.word} tone={viaTone(via.tone)} />
      ))}
      <Badge label={state.word} tone={state.tone} />
    </View>
  );

  return (
    <Section title={words.title} hue={6} action={badges}>
      <Choice<RelayMode>
        hue={0}
        options={MODES.map((m) => ({
          value: m,
          label: words[m],
          glyph: (ink: string) => <RouteMark mode={m} ink={ink} />,
        }))}
        value={mode}
        onChange={pick}
      />
      {said ? <Body>{said}</Body> : null}
      {relayWayLines(mode, words).map((line) => (
        <Body key={line}>{line}</Body>
      ))}
      {limit.text ? (
        <View style={styles.line}>
          {limit.value !== undefined ? (
            <View style={styles.limitMeter}>
              <Meter done={limit.value} total={1} />
            </View>
          ) : null}
          <View style={styles.grow}>
            <Body muted>{limit.text}</Body>
          </View>
        </View>
      ) : null}
      {mode === "own" ? (
        <Field label={words.address} value={address.value} onChange={address.type} placeholder={words.addressExample} error={addressNote} />
      ) : null}
      {mode === "own" && !addressNote && relayPlaintext(address.value) ? (
        <Notice id={relayPlaintextNoticeKey(address.value)}>{words.plaintextWarning}</Notice>
      ) : null}
      {mode === "own" ? (
        <Field
          label={words.proxy}
          hint={words.proxyHint}
          value={proxy.value}
          onChange={proxy.type}
          placeholder={words.proxyExample}
          error={proxy.error}
        />
      ) : null}
      {refusal ? <Refusal text={refusal} /> : null}
      <View style={[styles.actions, styles.end]}>
        <Button label={words.checkAgain} labelKey="relay.checkAgain" glyph="IconRetry" onPress={onRefresh} />
        <Button label={words.more} labelKey="relay.more" glyph="IconInfo" onPress={() => setOpen(true)} />
      </View>
      <RelayWindow open={open} mode={mode} words={words} onClose={() => setOpen(false)} />
    </Section>
  );
}

/**
 * What the relay card leaves to Info & setup, in the web window's two groups
 * stacked as on a narrow window: Info with the way, how a file travels, the
 * encryption and what the relay sees and does not see, then Setup with the
 * steps and what to check.
 */
function RelayWindow({ open, mode, words, onClose }: { open: boolean; mode: RelayMode; words: RelayCardText; onClose: () => void }) {
  const { p } = useTheme();
  const [copied, setCopied] = useState(false);
  const list = (items: string[]) => items.map((item) => <Body key={item}>{`• ${item}`}</Body>);
  const copy = () =>
    void engine.copy(RELAY_RUN_COMMAND).then(
      () => setCopied(true),
      () => {},
    );

  return (
    <Sheet open={open} title={relayWindowTitle(mode, words)} onClose={onClose}>
      <RelayGroup title={words.groupInfo}>
        <View style={styles.box}>
          <View style={styles.line}>
            <SvgXml xml={relayWayMark(mode)} width={30} height={29} />
            <Title>{relayWayTitle(mode, words)}</Title>
          </View>
          {relayWayLines(mode, words).map((line) => (
            <Body key={line}>{line}</Body>
          ))}
        </View>
        <View style={styles.box}>
          <Body>{words.routesLead}</Body>
          {relayRoutes(mode, words).map((route, i) => (
            <Body key={route}>{`${i + 1}. ${route}`}</Body>
          ))}
        </View>
        <View style={styles.box}>
          <Text style={[styles.strong, { color: p.text }]}>{words.e2eTitle}</Text>
          <Body>{words.e2e}</Body>
        </View>
        <SubCard title={words.seesTitle}>
          <Body>{words.seesLead}</Body>
          {list(relaySees(words))}
          <Text style={[styles.strong, { color: p.text }]}>{words.notSeesTitle}</Text>
          {list(relayHidden(words))}
        </SubCard>
      </RelayGroup>
      <RelayGroup title={words.groupSetup}>
        <SubCard title={words.setupTitle}>
          {relaySetupSteps(mode, words).map((step, i) => (
            <View key={step.text} style={styles.box}>
              <Body>{`${i + 1}. ${step.text}`}</Body>
              {step.command ? (
                <View style={styles.line}>
                  <View style={styles.grow}>
                    <Mono>{RELAY_RUN_COMMAND}</Mono>
                  </View>
                  <Button
                    label={copied ? words.copied : words.copy}
                    labelKey={copied ? "common.copied" : "common.copy"}
                    glyph={copied ? "IconCheck" : "IconCopy"}
                    wide={false}
                    onPress={copy}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </SubCard>
        <SubCard title={words.checkTitle}>
          <Body>{words.checkLead}</Body>
          {list(relayChecks(mode, words))}
        </SubCard>
      </RelayGroup>
    </Sheet>
  );
}

function RelayGroup({ title, children }: { title: string; children: ReactNode }) {
  const { p } = useTheme();
  return (
    <View style={styles.group}>
      <Text style={[styles.groupHead, { color: p.textSub, borderBottomColor: p.border }]}>{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  end: { justifyContent: "flex-end" },
  center: { alignItems: "center" },
  // Wraps, or two long labels clip on a narrow phone.
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  strong: { fontSize: text.body, fontWeight: "600" },
  mark: { fontSize: text.meta, fontWeight: "500" },
  way: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, minHeight: TOUCH },
  wayMark: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  next: { flexDirection: "row", alignItems: "flex-start", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  nextMark: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dimmed: { opacity: 0.45 },
  note: { paddingHorizontal: space.md, paddingVertical: space.sm + 2 },
  box: { gap: space.xs },
  noteText: { fontSize: text.subline, lineHeight: 18 },
  limitMeter: { width: 56 },
  group: { gap: space.lg },
  groupHead: { fontSize: text.title, fontWeight: "600", paddingBottom: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  member: { gap: space.xs, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  rule: { paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth },
  who: { flexDirection: "row", alignItems: "center", gap: space.md },
  logo: { width: 32, height: 32 },
  app: { gap: space.xs },
  // Two words to a row: the longest on the list still fits beside its number.
  slots: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  slot: {
    flexBasis: "45%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    minHeight: 32,
  },
  slotNumber: { width: 20, textAlign: "right", fontSize: text.meta, fontVariant: ["tabular-nums"] },
  slotWord: { flex: 1, fontFamily: "monospace", fontSize: text.subline },
  qr: { alignItems: "center", paddingTop: space.sm },
  count: { fontSize: text.meta, alignSelf: "flex-end" },
  waitDot: { width: 6, height: 6, borderRadius: 3 },
});

/**
 * A text field that saves once typing pauses, with why its last save was
 * refused. The screen reads the relay again whenever the group changes, which
 * must not undo what is being typed.
 */
function useTyped(saved: string, store: (value: string) => Promise<unknown>) {
  const { t } = useT();
  const [value, setValue] = useState(saved);
  const [error, setError] = useState<string | undefined>();
  const typing = useRef(false);
  // Counts keystrokes, so only the save of the last one ends the typing.
  const edits = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!typing.current) setValue(saved);
  }, [saved]);
  useEffect(() => () => clearTimeout(timer.current), []);

  function type(next: string) {
    const edit = ++edits.current;
    typing.current = true;
    setValue(next);
    setError(undefined);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      store(next)
        .catch((e: unknown) => setError(refusalText(t, e)))
        .finally(() => {
          if (edit === edits.current) typing.current = false;
        });
    }, SETTLE_MS);
  }

  return { value, error, type };
}
