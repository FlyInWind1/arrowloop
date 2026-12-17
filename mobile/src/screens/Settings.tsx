import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert,
  AppState,
  Keyboard,
  Linking,
  PermissionsAndroid,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Constants from "expo-constants";
import { api, EngineError } from "../api";
import { ownBackup, ownBackupFile, startExport } from "../backupFile";
import { AutoBackupSection } from "../autoBackup";
import { HistorySection } from "../historySection";
import { SystemLogSection } from "../systemLogSection";
import { reportLines, type Exit } from "../exits";
import { IntegrationsSection } from "../vpnSection";
import { rootActions, rootStatus, shizukuStatus, switchesHeld } from "../rootCard";
import {
  engine,
  type AppData,
  type AppDataState,
  type AppDataWay,
  type PickedFile,
  type RootTargetState,
  type SharedFolder,
} from "../engine";
import { askFileAccess } from "../fileAccess";
import { accessWords } from "../storageAsk";
import { useT, type T } from "../i18n";
import type { MoreStack, Nav } from "../nav";
import { FrameProvider, useFrame } from "../frame";
import { Glyph } from "../glyphs";
import { SettingsBack, SettingsColumn, SettingsRoot } from "../settingsNav";
import { SECTION_TILE, paneWidth, settingsGroups, settingsTiles, shownTile, tilesReordered, type SectionId, type TileId } from "../settingsTiles";
import { Instances } from "./Instances";
import { FortressSection, Pairing } from "./Pairing";
import { SyncSettings } from "./SyncSettings";
import { Targets } from "./Targets";
import { ACCENTS, BRAND, DEFAULT_ACCENT, PLATFORM, RAINBOW, resolveAccent, space, SYSTEM_ACCENT, text, TILE, TOUCH } from "../theme";
import {
  setAppearance,
  useAppearance,
  type BarLabelMode,
  type GlyphStyle,
  type JobView,
  type LabelMode,
  type Layout,
  type Light,
  type Shape,
  type ThemeChoice,
} from "../settings";
import { GLIMSTONE_VERSION } from "../glimstone/version";
import { toolRows, type Built } from "../toolRows";
import { COFFEE, DISCORD, PAYPAL, REPO } from "../../../web/src/lib/donate";
import { componentText } from "@glimstone/core/componentTexts";
import { toneChecked, toneChoices, toneOwn } from "@glimstone/core/toneChoice";
import { TONE_STRENGTHS, type ToneStrength } from "../../../web/src/lib/appearance";
import { ComponentsSection, VersionSection } from "../infoCards";
import { updatesFrom } from "../store";
import { MANUAL, PRIVACY } from "../../../web/src/lib/handbook";
import { reopenNotices } from "../notice";
import { accentName } from "../../../web/src/lib/accentName";
import { stopEvery } from "../../../web/src/lib/stopEvery";
import { flagEmoji } from "../../../web/src/lib/flagEmoji";
import { oledRefusal } from "../../../web/src/lib/theme";
import { errorText } from "../../../web/src/lib/errorText";
import { importSections } from "../../../web/src/lib/importPlan";
import { backupLocked } from "../../../web/src/lib/backupKey";
import { useClosingLoop, useDiscoUnlock, useLeafUnlock, useStoneUnlock, useStormUnlock } from "../eggs";
import { animateNext, useMotion, useSystemReduced, type MotionIntensity } from "../motion";
import { ColorPicker, EditableSwatch, ResetMark } from "../ColorPicker";
import { CryptoDonate } from "../donate";
import { Field } from "../fields";
import { FolderPicker } from "../FolderPicker";
import { ChoiceRow, DropButton } from "../choiceRow";
import { useWaiting } from "../waiting";
import { listOffered, shownJobView } from "../jobView";
import { useOtherInstances } from "../otherInstances";
import { useSystemAccent } from "../systemAccent";
import { accentChoice } from "../accentRow";
import { AppMark, BrandMark, CoffeeArt, DonateMark, ManualMark } from "../glyphs";
import { APPLE_SVG, DOCKER_SVG, FLATPAK_SVG, LINUX_SVG, TRUENAS_SVG, UNRAID_SVG, WINDOWS_SVG, ZIP_SVG } from "../../../web/src/lib/appMarks";
import { DOCKER_RUN, DOWNLOADS, TRUENAS_CATALOG, UNRAID_CA, sourceZip } from "../../../web/src/lib/downloads";
import {
  AxisLabel,
  Body,
  Button,
  Caption,
  Choice,
  Page,
  InfoBubble,
  Pair,
  README_GAP,
  ReadmeButton,
  ReadmeRow,
  Row,
  Section,
  Sheet,
  Toggle,
  useTheme,
} from "../ui";

/**
 * The settings: on a phone the navigation, whose rows each open a page of
 * cards, and beside the side bar the navigation in a column with the page it
 * picks. The cards keep the order every GlimStone phone app keeps: the
 * language, the phone's own permissions, the look, motion, then what this app
 * does, the other forms of ArrowLoop, the report, About and the danger zone.
 * Each card keeps its palette position wherever it stands.
 */
export function Settings() {
  const nav = useNavigation<Nav<MoreStack>>();
  const route = useRoute<RouteProp<MoreStack, "SettingsHome" | "SettingsPage">>();
  const opened = route.name === "SettingsPage" ? (route.params as MoreStack["SettingsPage"]).tile : null;
  const { t, lang } = useT();
  const frame = useFrame();
  const [picked, setPicked] = useState<TileId | null>(null);
  const look = useAppearance();
  const { p, scheme, accentInk, barLabels } = useTheme();
  const { intensity: motion } = useMotion();
  const reduced = useSystemReduced();
  const waiting = useWaiting();
  const storm = useStormUnlock();
  const leaf = useLeafUnlock();
  const stone = useStoneUnlock();
  const disco = useDiscoUnlock();
  const loop = useClosingLoop();
  const byInstance = listOffered(useOtherInstances().instances);

  const windowsMark = (lit: boolean, ink: string) => (
    <AppMark svg={WINDOWS_SVG} ink={lit ? ink : PLATFORM[scheme].windows} />
  );
  // Tux's beak and feet sit on the mark, so on the lit tile they take the
  // tile's own yellow and read as holes.
  const linuxMark = (lit: boolean, ink: string) => (
    <AppMark svg={LINUX_SVG} ink={lit ? ink : p.text} cut={lit ? TILE.linux.color : undefined} />
  );
  const appleMark = (lit: boolean, ink: string) => <AppMark svg={APPLE_SVG} ink={lit ? ink : p.text} />;
  const flatpakMark = (lit: boolean, ink: string) => (
    <AppMark svg={FLATPAK_SVG} ink={lit ? ink : PLATFORM[scheme].flatpak} />
  );

  const [granted, setGranted] = useState<boolean | null>(null);
  const [possible, setPossible] = useState(true);
  const [notify, setNotify] = useState<boolean | null>(null);
  const [doze, setDoze] = useState<boolean | null>(null);
  const [appData, setAppData] = useState<AppData | null>(null);
  const [shared, setShared] = useState<SharedFolder[]>([]);
  // "add" while the file picker is open, or the grant being given back.
  const [sharedBusy, setSharedBusy] = useState<string | null>(null);
  // What the switch or the way was moved to, shown while su or Shizuku answer.
  const [appDataWanted, setAppDataWanted] = useState<{ on?: boolean; way?: AppDataWay; rootTarget?: boolean } | null>(
    null,
  );
  // The su field's text once edited; it is stored when the field is left.
  const [suDraft, setSuDraft] = useState<string | null>(null);
  // Leaving the field can come before the render of the last keystroke, so
  // the store reads the text from here rather than from that render.
  const suTyped = useRef<string | null>(null);
  const [running, setRunning] = useState<boolean | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [pairable, setPairable] = useState(false);
  const [vpnOffered, setVpnOffered] = useState(false);
  const [lockable, setLockable] = useState(false);
  const [backupFile, setBackupFile] = useState("");
  const [backupFolder, setBackupFolder] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupSaid, setBackupSaid] = useState("");
  /** The password sheet: to lock the key of an export, or with restore, to open the key of a backup being put back. */
  const [lock, setLock] = useState<{ restore?: (password: string) => Promise<unknown> } | null>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [lockSaid, setLockSaid] = useState("");
  // Counters, so each export, import or copy that lands swells its button again.
  const [exported, setExported] = useState(0);
  const [imported, setImported] = useState(0);
  const [reported, setReported] = useState(0);
  const [dockered, setDockered] = useState(0);
  const [crypto, setCrypto] = useState(false);
  const [dockerCopied, setDockerCopied] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);
  const [exits, setExits] = useState<Exit[]>([]);
  const [built, setBuilt] = useState<Built | null>(null);
  const [updates, setUpdates] = useState(updatesFrom(""));
  const words = useMemo(() => componentText(lang), [lang]);
  const [removing, setRemoving] = useState(false);
  // Counts refusals, so each one shakes the button that was pressed.
  const [removeFailed, setRemoveFailed] = useState(0);
  useEffect(() => {
    if (!dockerCopied) return;
    const id = setTimeout(() => setDockerCopied(false), 1800);
    return () => clearTimeout(id);
  }, [dockerCopied]);
  useEffect(() => {
    if (!reportCopied) return;
    const id = setTimeout(() => setReportCopied(false), 2000);
    return () => clearTimeout(id);
  }, [reportCopied]);

  // The palette swatch a second press would open.
  const [armed, setArmed] = useState<number | null>(null);
  // The swatch the picker is open on.
  const [editing, setEditing] = useState<{ kind: "accent" | "tone" | "palette"; index: number; hex: string } | null>(
    null,
  );

  const system = useSystemAccent(scheme);
  const accent = accentChoice(look.accent, ACCENTS.map((a) => a.hex), SYSTEM_ACCENT);
  // The stone follows this colour while the ground tone is untouched.
  const shownAccent = resolveAccent(look.accent, system) ?? DEFAULT_ACCENT;
  const ownTone = toneOwn(look.tone);

  const palette = look.palette.length ? look.palette : RAINBOW;
  const themeNames = { dark: t("look.dark"), system: t("phone.system"), light: t("look.light") };
  const oledRefused = oledRefusal(look.theme, { sentence: t("look.oledLight", { ...themeNames }),...themeNames });
  const tiles = settingsTiles({ pairable, vpn: vpnOffered });
  const groups = settingsGroups(tiles);

  const openLock = (next: { restore?: (password: string) => Promise<unknown> }, said = "") => {
    setPassword("");
    setAgain("");
    setLockSaid(said);
    setLock(next);
  };

  const settleLock = () => {
    if (!lock) return;
    if (!lock.restore && password !== again) {
      setLockSaid(t("backup.passwordMismatch"));
      return;
    }
    setLock(null);
    if (lock.restore) void restore(lock.restore, password);
    else void exportSettings(password);
  };

  /**
   * Backs up the engine's settings and the jobs, with the install's key and
   * the targets when a password locks them, behind the phone's own lock where
   * there is one. The appearance and the lock belong to this install and stay out.
   */
  const exportSettings = async (password: string) => {
    const locked = await engine.hasDeviceLock().catch(() => false);
    if (locked && !(await engine.confirmDeviceLock(t("settings.export"), t("backup.secrets")).catch(() => false))) return;
    setBackupBusy(true);
    setBackupSaid("");
    try {
      const [config, current, key] = await Promise.all([api.config(), api.readSettings(), api.backupKey(password)]);
      const where = await engine.exportSettings(ownBackupFile(current, config, key.appKey, key.targets), backupFile);
      setBackupFile(where);
      setBackupSaid(t("settings.exported", { path: where }));
      setExported((n) => n + 1);
    } catch (e) {
      setBackupSaid((e as Error).message);
    } finally {
      setBackupBusy(false);
    }
  };

  /**
   * Reads the file before asking anything. Our own backup and an automatic
   * backup replace every job, so they ask with the web's sentence; a
   * FolderSync backup or export or a luckyBackup profile shows what it would add beside
   * the jobs already here. Backing out of Android's picker reads nothing and
   * says nothing.
   */
  const confirmImport = async (read: () => Promise<PickedFile | null>) => {
    setBackupBusy(true);
    setBackupSaid("");
    try {
      const file = await read();
      if (!file) return;
      const { name, text } = file;
      // A backup whose key is locked asks for the password once the replace is confirmed.
      const askReplace = (put: (password: string) => Promise<unknown>) =>
        Alert.alert(t("backup.import"), t("backup.confirm", { file: name }), [
          { text: t("confirm.cancel"), style: "cancel" },
          {
            text: t("backup.import"),
            onPress: () => (backupLocked(text) ? openLock({ restore: put }) : void restore(put, "")),
          },
        ]);
      if (ownBackup(text)) {
        // The engine opens the key and the targets before it replaces anything, so a wrong password changes nothing.
        askReplace((password) => api.restoreConfig(text, password));
        return;
      }
      const plan = await api.checkImport(file);
      const sections = importSections(plan, t)
        .map((s) => `${s.heading}\n${s.lines.map((line) => `• ${line}`).join("\n")}`)
        .join("\n\n");
      if (plan.source === "ArrowLoop") {
        // The engine's whole file, as an automatic backup keeps it.
        askReplace((password) => api.restoreConfig(text, password));
      } else if (plan.jobs.length === 0 && plan.targets.length === 0) {
        setBackupSaid([t("import.nothing"), sections].filter(Boolean).join("\n\n"));
      } else {
        Alert.alert(
          t("import.title", { source: plan.source }),
          `${t("import.confirm", { file: name })}\n\n${sections}`,
          [
            { text: t("confirm.cancel"), style: "cancel" },
            { text: t("import.add"), onPress: () => void addImported(file) },
          ],
        );
      }
    } catch (e) {
      setBackupSaid(errorText(t, e));
    } finally {
      setBackupBusy(false);
    }
  };

  const addImported = async (file: PickedFile) => {
    setBackupBusy(true);
    try {
      await api.applyImport(file);
      setBackupSaid(t("import.added"));
      setImported((n) => n + 1);
    } catch (e) {
      setBackupSaid(errorText(t, e));
    } finally {
      setBackupBusy(false);
    }
  };

  const restore = async (put: (password: string) => Promise<unknown>, password: string) => {
    setBackupBusy(true);
    setBackupSaid("");
    try {
      await put(password);
      setBackupSaid(t("settings.imported"));
      setImported((n) => n + 1);
      await refresh();
    } catch (e) {
      // Nothing was replaced, so the sheet comes back for another try.
      const code = e instanceof EngineError ? e.code : undefined;
      if (code === "backup-password") openLock({ restore: put }, t("backup.wrongPassword"));
      else if (code === "backup-locked") openLock({ restore: put });
      else setBackupSaid((e as Error).message);
    } finally {
      setBackupBusy(false);
    }
  };

  const refresh = useCallback(async () => {
    const [access, can, alive, exempt] = await Promise.all([
      engine.storageGranted(),
      engine.storagePossible(),
      // The process handle is null when the engine was already up at launch.
      engine.answering(),
      engine.batteryExempt(),
    ]);
    setGranted(access);
    setPossible(can);
    setRunning(alive);
    setDoze(exempt);
    engine.hasDeviceLock().then(setLockable, () => setLockable(false));
    // Not awaited: starting the server can take seconds.
    engine.appData().then(setAppData, () => {});
    engine.sharedFolders().then(setShared, () => {});
    // Shows where a backup would go before one exists.
    engine.backupPath().then(
      (where) => setBackupFile((old) => old || where),
      () => {},
    );
    setNotify(await notificationsGranted());
    api.capabilities().then(
      (c) => {
        setVersion(c.version);
        setPairable(c.pairing === true);
        setVpnOffered(c.vpn === true);
      },
      () => setVersion(null),
    );
    api.buildVersions().then(
      (v) => setBuilt(v),
      () => {},
    );
    engine.installer().then(
      (installer) => setUpdates(updatesFrom(installer)),
      () => {},
    );
    engine.exits().then(setExits, () => {});
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Two of the permissions are granted on system pages with no result
  // callback, so they are read again when the app returns.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "active" && refresh());
    return () => sub.remove();
  }, [refresh]);

  const changeAppData = (
    wanted: { on?: boolean; way?: AppDataWay; rootTarget?: boolean },
    change: () => Promise<AppData>,
  ) => {
    setAppDataWanted(wanted);
    change()
      .then(setAppData, () => {})
      .finally(() => setAppDataWanted(null));
  };
  const changeShared = (busy: string, change: () => Promise<SharedFolder[]>) => {
    setSharedBusy(busy);
    change()
      .then(setShared, () => {})
      .finally(() => setSharedBusy(null));
  };
  const appDataOn = appDataWanted?.on ?? (appData !== null && appData.state !== "off");
  const rootTargetOn = appDataWanted?.rootTarget ?? (appData !== null && appData.rootTarget !== "off");
  const access = appData && rootActions(appData);
  const held = appData && switchesHeld({ ...appData, appDataOn, rootTargetOn });
  const su = suDraft ?? appData?.su ?? "";
  const suValid = SU_COMMAND.test(su);
  const storeSu = () => {
    const typed = suTyped.current;
    if (appData && typed !== null && SU_COMMAND.test(typed) && typed !== appData.su) {
      changeAppData({}, () => engine.setAppDataSu(typed));
    }
  };
  // Android's back key hides the keyboard but leaves the field focused, so
  // hiding the keyboard stores the entry too.
  const storeSuLater = useRef(storeSu);
  storeSuLater.current = storeSu;
  useEffect(() => {
    const hidden = Keyboard.addListener("keyboardDidHide", () => storeSuLater.current());
    return () => hidden.remove();
  }, []);

  // What a report needs and nothing more. No path, no job or target name and
  // no address: it is meant to be pasted into a public issue.
  const appVersion = Constants.expoConfig?.version ?? "?";
  const reportHead = [
    `app:      ${appVersion} (${Constants.expoConfig?.android?.versionCode ?? "?"})`,
    `engine:   ${version ?? "?"}`,
    `android:  ${Platform.Version}`,
    `language: ${lang}`,
    `look:     design=${look.theme}${look.theme === "system" ? ` (${scheme})` : ""} corners=${look.shape} rainbow=${look.rainbow ? "on" : "off"} labels=${look.labels} bar=${barLabels} motion=${look.motion}${reduced ? " (reduced)" : ""} light=${look.light} glyphs=${look.glyphs}`,
    `glimstone: ${GLIMSTONE_VERSION}`,
  ].join("\n");
  const report = [reportHead, ...reportLines(exits)].join("\n");

  /**
   * Asks before taking every job and every storage location out of the app,
   * naming how many of each. The files themselves stay where they are. What
   * runs once the answer is given is stopped, and the jobs go only after those
   * runs have ended, so nothing writes after its job is gone.
   */
  const removeAll = async () => {
    try {
      const [config, storage] = await Promise.all([api.config(), api.storage()]);
      const targets = storage.remotes;
      Alert.alert(
        t("danger.removeAll"),
        t("danger.confirm", { jobs: config.jobs.length, targets: targets.length }),
        [
          { text: t("confirm.cancel"), style: "cancel" },
          {
            text: t("danger.confirmButton"),
            // Not "destructive": the question is the warning, not the colour.
            onPress: async () => {
              setRemoving(true);
              try {
                if (!(await stopEvery(api, { within: 30_000, every: 500 }))) throw new Error("a run did not stop");
                await api.writeConfig({ ...(await api.config()), jobs: [] });
                for (const target of targets) await api.deleteRemote(target.name);
              } catch {
                setRemoveFailed((n) => n + 1);
              } finally {
                setRemoving(false);
                waiting.refresh();
              }
            },
          },
        ],
      );
    } catch {
      setRemoveFailed((n) => n + 1);
    }
  };

  const page = (
    <Page>
      <SettingsBack />
      {/* The language comes first: somebody who cannot read the screen comes
          looking for exactly this. */}
      <OnTile section="language">
        <Section title={t("look.language")} hue={0}>
          {/* A dropdown that opens a page rather than a list: forty languages
              want a page. The notch names the setting, so the control shows
              only the language in use. */}
          <DropButton
            accessibilityLabel={`${t("look.language")}: ${langName(lang)}`}
            onPress={() => nav.navigate("Language")}
            style={styles.language}
          >
            {/* The flag is an emoji, not a glyph. */}
            <Text style={styles.flag}>{flagEmoji(langFlag(lang))}</Text>
            <Text style={[styles.languageName, { color: p.text }]} numberOfLines={1}>
              {langName(lang)}
            </Text>
          </DropButton>
        </Section>
      </OnTile>

      {/* An older engine has no built-in VPN, and then no such card. */}
      <OnTile section="integrations">{vpnOffered ? <IntegrationsSection hue={8} /> : null}</OnTile>
      <OnTile section="fortress">{pairable ? <FortressSection hue={9} /> : null}</OnTile>

      {/* Each switch reads Android's state; a tap opens the request dialog or
          the settings page, and the switch follows what Android reports when
          the app returns. */}
      <OnTile section="thisPhone">
        <Section title={t("phone.thisPhone")} hue={4}>
          <Toggle
            label={t("phone.access")}
            // Where Android 10 withholds it whatever the app asks, the switch
            // cannot move, and the bubble says why.
            hint={possible ? t(accessWords(Number(Platform.Version)).hint) : t("phone.accessNone")}
            // Off until the answer arrives.
            value={granted === true}
            disabled={!possible}
            onChange={() => void askFileAccess().then(refresh)}
          />
          {/* What an app offers in Android's file picker needs neither root
              nor Shizuku, so it stands apart from Android/data. */}
          <Button
            label={t("phone.sharedAdd")}
            glyph="IconFolderAdd"
            hint={t("phone.sharedAddHint")}
            busy={sharedBusy === "add"}
            disabled={sharedBusy !== null}
            onPress={() => changeShared("add", engine.addSharedFolder)}
          />
          {shared.map((folder) => (
            <Row
              key={folder.uri}
              label={`${folder.name} · ${folder.app}`}
              control={
                <Button
                  label={t("phone.sharedRemove")}
                  glyph="IconTrash"
                  wide={false}
                  busy={sharedBusy === folder.uri}
                  disabled={sharedBusy !== null}
                  onPress={() => changeShared(folder.uri, () => engine.removeSharedFolder(folder.uri))}
                />
              }
            />
          ))}
          <Toggle
            label={t("phone.notify")}
            hint={t("phone.permissionHint")}
            value={notify === true}
            onChange={() => {
              // After a refusal Android shows no dialog, so the settings page is
              // the fallback.
              if (notify) engine.openNotificationSettings();
              else askNotifications().then((ok) => (ok ? refresh() : engine.openNotificationSettings()));
            }}
          />
          <Toggle
            label={t("phone.doze")}
            hint={t("phone.dozeOff")}
            value={doze === true}
            onChange={() => engine.openBatterySettings().catch(() => engine.openAppSettings())}
          />
          {/* The phone's own lock rather than an app PIN, so there is no second
              secret to forget. */}
          <Toggle
            label={t("settings.lockOn")}
            hint={lockable ? t("settings.lockHint") : t("settings.lockUnavailable")}
            value={look.lock}
            disabled={!lockable}
            onChange={(on) => {
              // The lock is tried before it is switched on, so it cannot lock
              // somebody out.
              if (!on) {
                setAppearance({ lock: false });
                return;
              }
              engine
                .confirmDeviceLock(t("settings.lock"), t("settings.lockHint"))
                .then((ok) => ok && setAppearance({ lock: true }))
                .catch(() => {});
            }}
          />
        </Section>
      </OnTile>

      {/* Everything that needs root or Shizuku: first how su and Shizuku
          answer, then what uses them. */}
      <OnTile section="root">
        <Section title={t("phone.rootCard")} hint={t("phone.rootCardHint")} hue={2}>
          {appData ? (
            <>
              <Pair label={t("phone.appDataWayRoot")} value={t(rootStatus(appData.rootAnswer))} />
              <Field
                label={t("phone.appDataSu")}
                hint={t("phone.appDataSuHint")}
                value={su}
                onChange={(next) => {
                  suTyped.current = next;
                  setSuDraft(next);
                }}
                onBlur={storeSu}
                error={suValid ? undefined : t("phone.appDataSuBad")}
              />
              {access?.requestRoot ? (
                <View style={styles.actions}>
                  <Button
                    label={t("phone.appDataRequestRoot")}
                    glyph="IconUnlock"
                    busy={appDataWanted !== null}
                    onPress={() => changeAppData({}, engine.requestRoot)}
                  />
                </View>
              ) : null}
              <Pair
                label="Shizuku"
                value={t(shizukuStatus(appData.shizukuState))}
                hint={t("phone.appDataGetShizukuHint")}
              />
              {access?.askShizuku ? (
                <View style={styles.actions}>
                  <Button
                    label={t("phone.appDataAsk")}
                    glyph="IconUnlock"
                    onPress={() => engine.askShizuku().then(setAppData, () => {})}
                  />
                </View>
              ) : null}
              {access?.getShizuku ? (
                <Button
                  label={t("phone.appDataGetShizuku")}
                  glyph="IconDownload"
                  onPress={() => Linking.openURL(SHIZUKU_DOWNLOAD)}
                />
              ) : null}
            </>
          ) : null}
          <Toggle
            label={t("phone.appData")}
            hint={t("phone.appDataHint")}
            value={appDataOn}
            disabled={appData === null || appDataWanted !== null || held?.appData != null}
            onChange={(on) => changeAppData({ on }, () => engine.setAppData(on))}
          />
          {held?.appData ? <Caption>{t(held.appData)}</Caption> : null}
          {appData && appDataOn ? (
            <>
              {/* The way that works is marked until one is picked; a way that
                  cannot work here is dimmed, and the line below says why. */}
              <Choice<AppDataWay>
                hue={0}
                value={appDataWanted?.way ?? appData.way}
                disabled={appDataWanted !== null}
                onChange={(way) => {
                  if (way !== appData.way) changeAppData({ way }, () => engine.setAppDataWay(way));
                }}
                options={[
                  { value: "root", label: t("phone.appDataWayRoot"), disabled: !appData.root },
                  { value: "shizuku", label: "Shizuku", disabled: !appData.shizuku },
                ]}
              />
              {appDataWanted === null && appData.state !== "off" ? (
                <Caption>{appDataSaid(appData.state, appData, t)}</Caption>
              ) : null}
            </>
          ) : null}
          <Toggle
            label={t("phone.rootTarget")}
            hint={t("phone.rootTargetHint")}
            value={rootTargetOn}
            disabled={appData === null || appDataWanted !== null || held?.rootTarget != null}
            onChange={(on) => changeAppData({ rootTarget: on }, () => engine.setRootTarget(on))}
          />
          {held?.rootTarget ? <Caption>{t(held.rootTarget)}</Caption> : null}
          {appData && appDataWanted === null && appData.rootTarget !== "off" ? (
            <Caption>{rootTargetSaid(appData.rootTarget, t)}</Caption>
          ) : null}
        </Section>
      </OnTile>

      {/* The selectors on this page count through the palette in the order
          they stand: the Android/data way, Design, Corners, Lighting, Icons,
          Layout, the two label rows, the job list, then Motion. */}
      <OnTile section="appearance">
        <Section title={t("phone.appearance")} hue={1}>
          <AxisLabel>{t("phone.design")}</AxisLabel>
          <Choice<ThemeChoice>
            hue={1}
            value={look.theme}
            onChange={(theme) => setAppearance({ theme })}
            options={[
              { value: "dark", label: t("look.dark"), glyph: "IconMoon" },
              { value: "light", label: t("look.light"), glyph: "IconSun" },
              { value: "system", label: t("phone.system"), glyph: "IconThemeSystem" },
            ]}
          />
          {/* Stepped back while light shows, since it waits for the dark look
              rather than being off. Under Light it refuses instead, and the
              reason has to stay readable. */}
          <View style={scheme === "dark" || oledRefused ? null : styles.dimmed}>
            <Toggle
              label={t("look.oled")}
              hint={t("look.oledHint")}
              value={look.oled}
              onChange={(oled) => setAppearance({ oled })}
              refused={oledRefused}
            />
          </View>
          {/* How far the design above leans toward the ground tone. The tone's
              colours stand under the accent, since the row starts with it. */}
          <ChoiceRow<ToneStrength>
            label={t("look.toneStrength")}
            hue={1}
            value={look.toneStrength}
            onChange={(toneStrength) => setAppearance({ toneStrength })}
            options={TONE_STRENGTHS.map((s) => ({ value: s, label: t(TONE_KEY[s]), glyph: TONE_GLYPH[s] }))}
          />

          <AxisLabel hint={t("look.cornersHint")}>{t("look.corners")}</AxisLabel>
          <Choice<Shape>
            hue={2}
            value={look.shape}
            onChange={(shape) => {
              setAppearance({ shape });
              leaf.tap(shape);
            }}
            options={[
              { value: "round", label: t("look.round"), glyph: "IconCornerRound" },
              { value: "soft", label: t("look.soft"), glyph: "IconCornerSoft" },
              { value: "square", label: t("look.square"), glyph: "IconCornerSquare" },
              ...(leaf.offered ? [{ value: "leaf" as Shape, label: t("look.leaf"), glyph: "IconCornerLeaf" }] : []),
            ]}
          />

          <AxisLabel hint={t("look.lightingHint")}>{t("look.lighting")}</AxisLabel>
          <Choice<Light>
            hue={4}
            value={look.light}
            onChange={(light) => {
              setAppearance({ light });
              stone.tap(light);
            }}
            options={[
              { value: "off", label: t("look.lightOff"), glyph: "IconLightOff" },
              { value: "edge", label: t("look.lightEdge"), glyph: "IconLightEdge" },
              { value: "glow", label: t("look.lightGlow"), glyph: "IconLightGlow" },
              ...(stone.offered ? [{ value: "stone" as Light, label: t("look.lightStone"), glyph: "IconLightStone" }] : []),
            ]}
          />

          <AxisLabel hint={t("look.glyphsHint")}>{t("look.glyphs")}</AxisLabel>
          <Choice<GlyphStyle>
            hue={5}
            value={look.glyphs}
            onChange={(glyphs) => setAppearance({ glyphs })}
            options={[
              { value: "filled", label: t("look.glyphsFilled"), glyph: "IconGlyphsFilled" },
              { value: "line", label: t("look.glyphsLine"), glyph: "IconGlyphsLine" },
            ]}
          />

          {/* Reset tile order stands beside the layout, since only the tiles
              that come with cards can be moved. */}
          <AxisLabel hint={words.layout.hint}>{words.layout.label}</AxisLabel>
          <Choice<Layout>
            hue={6}
            value={look.layout}
            onChange={(layout) => setAppearance({ layout })}
            options={[
              { value: "cards", label: words.layout.cards, glyph: "IconLayoutCards" },
              { value: "flat", label: words.layout.flat, glyph: "IconLayoutFlat" },
            ]}
          />
          {look.layout === "cards" && tilesReordered(groups, look.settingsOrder) ? (
            <View style={styles.resetOrder}>
              <Button label={words.settingsNav.resetOrder} labelKey="look.orderReset" onPress={() => setAppearance({ settingsOrder: [] })} />
            </View>
          ) : null}

          {/* Three modes, without the web's pointer-based `reactive`. The bottom
              bar has its own setting, since it fits five words across the width. */}
          <AxisLabel hint={t("look.labelsHint")}>{t("look.labels")}</AxisLabel>
          <Choice<LabelMode>
            hue={3}
            byContent
            // A stored `reactive` shows as symbols, which is how it rendered.
            value={look.labels === "reactive" ? "glyph" : look.labels}
            onChange={(labels) => setAppearance({ labels })}
            options={[
              { value: "text", label: t("look.labelText"), glyph: "IconLabelText" },
              { value: "textGlyph", label: t("look.labelTextGlyph"), glyph: "IconLabelTextGlyph" },
              { value: "glyph", label: t("look.labelGlyph"), glyph: "IconLabelGlyph" },
            ]}
          />
          <AxisLabel hint={t("look.barLabelsHint")}>{t("look.barLabels")}</AxisLabel>
          <Choice<BarLabelMode>
            hue={4}
            byContent
            // The resolved mode, so a stored "same" still lights a segment; see
            // barMode in ui.tsx.
            value={barLabels}
            onChange={(barLabels) => setAppearance({ barLabels })}
            options={[
              { value: "text", label: t("look.labelText"), glyph: "IconLabelText" },
              { value: "textGlyph", label: t("look.labelTextGlyph"), glyph: "IconLabelTextGlyph" },
              { value: "glyph", label: t("look.labelGlyph"), glyph: "IconLabelGlyph" },
            ]}
          />
          <Toggle
            label={t("look.overviewOnBar")}
            hint={t("look.overviewHint")}
            value={look.overviewOnBar}
            onChange={(overviewOnBar) => setAppearance({ overviewOnBar })}
          />
          {pairable ? (
            <Toggle
              label={t("look.instancesInMore")}
              hint={t("look.pinTileHint")}
              value={look.instancesInMore}
              onChange={(instancesInMore) => setAppearance({ instancesInMore })}
            />
          ) : null}

          {/* The list by instance only says more than the other two once a
              second instance answers, so it waits for one. Until then a
              stored choice of it shows as the layout's view it falls back to. */}
          <AxisLabel hint={t("look.jobViewHint")}>{t("look.jobView")}</AxisLabel>
          <Choice<JobView>
            hue={5}
            value={shownJobView(look.pickedJobView, look.layout, byInstance)}
            onChange={(pickedJobView) => setAppearance({ pickedJobView })}
            options={[
              { value: "cards", label: t("jobs.view.cards"), glyph: "IconRowComfortable" },
              { value: "compact", label: t("jobs.view.compact"), glyph: "IconRowCompact" },
              ...(byInstance ? [{ value: "list" as JobView, label: t("jobs.view.list"), glyph: "IconServer" }] : []),
            ]}
          />

          {/* An accent preset chooses on a press and the own swatch at the end
              opens the picker. A palette swatch chooses on the first press and
              opens the picker on a second. The web's reactive switch is left
              out, since a phone has no pointer. */}
          <AxisLabel>{t("look.colors")}</AxisLabel>
          {/* Dimmed rather than hidden while the rainbow is on, so it still shows
              which accent returns when the rainbow is switched off. */}
          <View style={[styles.axisRow, look.rainbow ? styles.dimmed : null]} pointerEvents={look.rainbow ? "none" : "auto"}>
            <View style={styles.axisRowInner}>
              <Body>{t("look.accent")}</Body>
              <View style={styles.swatches}>
                {system ? (
                  <EditableSwatch
                    hex={system}
                    label={t("look.systemAccent")}
                    hint={t("look.systemAccentTip")}
                    glyph="IconAccentSystem"
                    selected={look.accent === SYSTEM_ACCENT}
                    onPress={() => {
                      setArmed(null);
                      setAppearance({ accent: SYSTEM_ACCENT });
                    }}
                  />
                ) : null}
                {ACCENTS.map((a, i) => (
                  <EditableSwatch
                    key={a.hex}
                    hex={a.hex}
                    label={accentName(t, a)}
                    selected={i === accent.preset}
                    onPress={() => {
                      setArmed(null);
                      setAppearance({ accent: a.hex });
                    }}
                  />
                ))}
                {/* Wears the rainbow until a colour is mixed, then that one. */}
                <EditableSwatch
                  hex={accent.mixed ?? ACCENTS[0]!.hex}
                  colors={accent.mixed ? undefined : RAINBOW}
                  label={accent.mixed ? accent.mixed.toUpperCase() : words.hueChoice.own}
                  hint={words.hueChoice.ownHint}
                  selected={!!accent.mixed}
                  onPress={() => {
                    setArmed(null);
                    setEditing({
                      kind: "accent",
                      index: -1,
                      hex: accent.mixed ?? (look.accent === SYSTEM_ACCENT ? (system ?? ACCENTS[0]!.hex) : look.accent),
                    });
                  }}
                />
              </View>
            </View>
          </View>

          {/* The stone keeps its tone under the rainbow too, so this row stays live. */}
          <View style={styles.axisRow}>
            <View style={styles.axisRowInner}>
              <View style={styles.axisName}>
                <Body>{t("look.tone")}</Body>
                <InfoBubble tip={t("look.toneHint")} />
              </View>
              <View style={styles.swatches}>
                {toneChoices().map((choice, i) => (
                  <EditableSwatch
                    key={choice || "accent"}
                    hex={choice || shownAccent}
                    label={choice ? accentName(t, ACCENTS[i - 1]!) : t("look.toneFollow")}
                    selected={i === toneChecked(look.tone)}
                    onPress={() => {
                      setArmed(null);
                      setAppearance({ tone: choice || undefined });
                    }}
                  />
                ))}
                <EditableSwatch
                  hex={ownTone ?? shownAccent}
                  colors={ownTone ? undefined : RAINBOW}
                  label={ownTone ? ownTone.toUpperCase() : words.hueChoice.own}
                  hint={words.hueChoice.ownHint}
                  selected={!!ownTone}
                  onPress={() => {
                    setArmed(null);
                    setEditing({ kind: "tone", index: -1, hex: ownTone ?? shownAccent });
                  }}
                />
              </View>
            </View>
          </View>

          <Toggle
            label={t("look.rainbowOn")}
            hint={t("look.rainbowHint")}
            value={look.rainbow}
            hue={0}
            onChange={(rainbow) => {
              animateNext(motion);
              setAppearance({ rainbow });
              disco.turned(rainbow);
            }}
          />

          {look.rainbow && (
            <View>
              <Toggle
                label={t("look.rainbowRotate")}
                hint={t("look.rotateHint")}
                value={look.rainbowRotate}
                hue={1}
                onChange={(rainbowRotate) =>
                  setAppearance({
                    rainbowRotate,
                    // A new offset each time it is switched on.
                    rainbowSeed: rainbowRotate ? (look.rainbowSeed + 1) % 8 : 0,
                  })
                }
              />

              {disco.offered && (
                <Toggle
                  label={t("look.disco")}
                  hint={t("look.discoHint")}
                  value={look.disco}
                  hue={2}
                  onChange={(on) => setAppearance({ disco: on })}
                />
              )}

              <View style={styles.axisRow}>
                <View style={styles.axisName}>
                  <Body>{t("look.palette")}</Body>
                  <InfoBubble tip={t("look.paletteHint")} />
                </View>
                <View style={styles.swatches}>
                  {palette.map((hex, i) => (
                    <EditableSwatch
                      key={`${i}-${hex}`}
                      hex={hex}
                      label={hex.toUpperCase()}
                      // All palette colours are in force, so the ring marks the
                      // swatch a second press would open.
                      selected={armed === i}
                      onPress={() => {
                        if (armed === i) {
                          setEditing({ kind: "palette", index: i, hex });
                          setArmed(null);
                        } else {
                          setArmed(i);
                        }
                      }}
                    />
                  ))}
                </View>
                <ResetMark
                  label={t("look.paletteReset")}
                  disabled={palette.join() === RAINBOW.join()}
                  onPress={() => setAppearance({ palette: [] })}
                />
              </View>
            </View>
          )}
          <Row
            label={t("settings.hiddenNotices")}
            hint={t("settings.hiddenNoticesHintPhone")}
            control={
              <Button
                label={t("settings.hiddenNoticesShow")}
                labelKey="settings.hiddenNoticesShow"
                wide={false}
                disabled={look.closedNotices.length === 0}
                onPress={reopenNotices}
              />
            }
          />
        </Section>
      </OnTile>

      {/* While the phone asks for less motion the bubble says so, or somebody
          picks the liveliest level, sees nothing move and takes it for a bug.
          The picker stays live: the choice is stored and comes back the
          moment the phone's setting does. The storm is not stopped by it, so
          the sentence does not show then. */}
      <OnTile section="motion">
        <Section
          title={t("look.motion")}
          hint={reduced && look.motion !== "storm" ? `${t("look.motionHint")} ${t("phone.motionReduced")}` : t("look.motionHint")}
          hue={5}
        >
          <Choice<MotionIntensity>
            hue={6}
            value={look.motion}
            onChange={(motion) => {
              // Animated at the new level, as a preview of it.
              animateNext(motion);
              setAppearance({ motion });
              // Taps on the chosen level count towards the storm; see eggs.tsx.
              storm.tap(motion);
            }}
            options={[
              { value: "off", label: t("look.motionOff"), glyph: "IconMotionOff" },
              { value: "subtle", label: t("look.motionSubtle"), glyph: "IconMotionSubtle" },
              { value: "wild", label: t("look.motionWild"), glyph: "IconMotionWild" },
              ...(storm.offered ? [{ value: "storm" as MotionIntensity, label: t("look.motionStorm"), glyph: "IconMotionStorm" }] : []),
            ]}
          />
        </Section>
      </OnTile>

      <OnTile section="engine">
        <Section title={t("phone.syncEngine")} hint={t("phone.engineHint")} hue={9}>
          <Body>{running ? t("phone.engineOn") : t("phone.engineOff")}</Body>
          <View style={styles.actions}>
            {running ? (
              <Button
                label={t("phone.engineStop")}
                labelKey="phone.engineStop"
                onPress={() => engine.stop().then(refresh)}
              />
            ) : (
              <Button
                label={t("phone.engineStart")}
                labelKey="phone.engineStart"
                onPress={() => engine.start().then(refresh)}
              />
            )}
          </View>
        </Section>
      </OnTile>

      {/* One file with a fixed name in Downloads unless another place is
          typed or chosen. A file from anywhere else, a cloud app's included,
          comes in through Android's own picker. */}
      <OnTile section="backup">
        <Section title={t("settings.backup")} hint={`${t("settings.backupHint")} ${t("backup.importOthers")}`} hue={10}>
          <Field
            label={t("settings.backupFile")}
            value={backupFile}
            onChange={setBackupFile}
            placeholder="/storage/emulated/0/Download"
          />
          <Button label={t("pick.title")} labelKey="pick.title" onPress={() => setBackupFolder(true)} />
          {/* A folder takes the backup under its fixed name. */}
          <FolderPicker
            visible={backupFolder}
            start={backupFile.slice(0, backupFile.lastIndexOf("/")) || undefined}
            onPick={(path) => {
              setBackupFile(path);
              setBackupFolder(false);
            }}
            onClose={() => setBackupFolder(false)}
          />
          {/* Both side by side in one row, as on the web, and what they cover in
              the card's (i). They share the row, so its edges are the edges of
              the buttons above and below. */}
          <View style={styles.actions}>
            <Button
              label={t("settings.export")}
              labelKey="settings.export"
              busy={backupBusy}
              confirm={exported}
              onPress={() =>
                void startExport(
                  () => api.autoBackups().then((s) => s.locked),
                  () => openLock({}),
                  exportSettings,
                )
              }
            />
            <Button
              label={t("settings.import")}
              labelKey="settings.import"
              busy={backupBusy}
              confirm={imported}
              onPress={() =>
                void confirmImport(async () => ({ name: backupFile, text: await engine.importSettings(backupFile) }))
              }
            />
          </View>
          <Button
            label={t("settings.importPick")}
            labelKey="settings.importPick"
            busy={backupBusy}
            onPress={() => void confirmImport(engine.pickBackup)}
          />
          {backupSaid ? <Body>{backupSaid}</Body> : null}
          <Sheet open={lock !== null} title={lock?.restore ? t("backup.import") : t("settings.export")} centred onClose={() => setLock(null)}>
            {lock?.restore ? <Body>{t("backup.locked")}</Body> : null}
            <Field
              label={t("backup.password")}
              value={password}
              secret
              onChange={(next) => {
                setPassword(next);
                setLockSaid("");
              }}
              error={lock?.restore ? lockSaid || undefined : undefined}
            />
            {lock && !lock.restore ? (
              <Field
                label={t("backup.passwordRepeat")}
                value={again}
                secret
                onChange={(next) => {
                  setAgain(next);
                  setLockSaid("");
                }}
                error={lockSaid || undefined}
              />
            ) : null}
            {lock && !lock.restore ? <Body>{t("backup.secrets")}</Body> : null}
            <Button
              label={lock?.restore ? t("backup.import") : t("settings.export")}
              labelKey={lock?.restore ? "backup.import" : "settings.export"}
              onPress={settleLock}
            />
          </Sheet>
        </Section>
      </OnTile>

      <OnTile section="autoBackup">
        {/* A restore replaces the settings the card read when it opened, and a stale card would write them back. */}
        <AutoBackupSection key={imported} hue={11} />
      </OnTile>

      <OnTile section="history">
        <HistorySection key={imported} hue={12} />
      </OnTile>

      <OnTile section="systemLog">
        <SystemLogSection hue={13} head={reportHead} exits={exits} />
      </OnTile>

      {/* The forms of ArrowLoop a phone is not, in the README's order: the
          server first, then the desktop app. Every download is the newest
          release, and each card names it. */}
      <OnTile section="server">
        <Section title={t("apps.serverTitle")} hint={t("apps.serverHint")} hue={6}>
          <ReadmeRow>
            <ReadmeButton
              label={t("apps.unraid")}
              sub={t("apps.unraidSub")}
              tile={TILE.unraid}
              mark={(lit, ink) => <AppMark svg={UNRAID_SVG} ink={lit ? ink : p.text} />}
              onPress={() => Linking.openURL(UNRAID_CA)}
            />
            <ReadmeButton
              label={t("apps.truenas")}
              sub={t("apps.truenasSub")}
              tile={TILE.truenas}
              mark={(lit, ink) => <AppMark svg={TRUENAS_SVG} ink={lit ? ink : TILE.truenas.color} />}
              onPress={() => Linking.openURL(TRUENAS_CATALOG)}
            />
            <ReadmeButton
              label={t("apps.docker")}
              sub={dockerCopied ? t("apps.copied") : t("apps.dockerSub")}
              tile={TILE.docker}
              hint={`${t("apps.dockerHint")} ${DOCKER_RUN}`}
              mark={(lit, ink) => <AppMark svg={DOCKER_SVG} ink={lit ? ink : PLATFORM[scheme].docker} />}
              confirm={dockered}
              onPress={() =>
                void engine.copy(DOCKER_RUN).then(
                  () => {
                    setDockerCopied(true);
                    setDockered((n) => n + 1);
                  },
                  () => {},
                )
              }
            />
            <ReadmeButton
              label={t("apps.source")}
              sub={t("apps.zipSub")}
              tile={TILE.zip}
              mark={(lit, ink) => <AppMark svg={ZIP_SVG} ink={lit ? ink : p.textSub} />}
              onPress={() => Linking.openURL(sourceZip(version ?? ""))}
            />
          </ReadmeRow>
          <VersionLine version={version} />
        </Section>
      </OnTile>

      {/* A row per system keeps each ARM build beside its own. */}
      <OnTile section="desktop">
        <Section title={t("apps.desktopTitle")} hint={t("apps.desktopHint")} hue={7}>
          <View style={styles.readmeRows}>
            <ReadmeRow>
              <ReadmeButton
                label={t("apps.windows")}
                sub="x64"
                tile={TILE.windows}
                mark={windowsMark}
                onPress={() => Linking.openURL(DOWNLOADS.windows)}
              />
              <ReadmeButton
                label={t("apps.windows")}
                sub="ARM64"
                tile={TILE.windows}
                mark={windowsMark}
                onPress={() => Linking.openURL(DOWNLOADS.windowsArm)}
              />
            </ReadmeRow>
            <ReadmeRow>
              <ReadmeButton
                label={t("apps.macos")}
                sub={t("apps.macosSub")}
                tile={TILE.apple}
                mark={appleMark}
                onPress={() => Linking.openURL(DOWNLOADS.macos)}
              />
              <ReadmeButton
                label={t("apps.macos")}
                sub="Zip"
                tile={TILE.apple}
                mark={appleMark}
                onPress={() => Linking.openURL(DOWNLOADS.macosZip)}
              />
            </ReadmeRow>
            <ReadmeRow>
              <ReadmeButton
                label={t("apps.linux")}
                sub="x64"
                tile={TILE.linux}
                mark={linuxMark}
                onPress={() => Linking.openURL(DOWNLOADS.linux)}
              />
              <ReadmeButton
                label={t("apps.linux")}
                sub="ARM64"
                tile={TILE.linux}
                mark={linuxMark}
                onPress={() => Linking.openURL(DOWNLOADS.linuxArm)}
              />
            </ReadmeRow>
            <ReadmeRow>
              <ReadmeButton
                label={t("apps.appimage")}
                sub="x64"
                tile={TILE.linux}
                mark={linuxMark}
                onPress={() => Linking.openURL(DOWNLOADS.appimage)}
              />
              <ReadmeButton
                label={t("apps.appimage")}
                sub="ARM64"
                tile={TILE.linux}
                mark={linuxMark}
                onPress={() => Linking.openURL(DOWNLOADS.appimageArm)}
              />
            </ReadmeRow>
            <ReadmeRow>
              <ReadmeButton
                label={t("apps.flatpak")}
                sub="x64"
                tile={TILE.flatpak}
                mark={flatpakMark}
                onPress={() => Linking.openURL(DOWNLOADS.flatpak)}
              />
              <ReadmeButton
                label={t("apps.flatpak")}
                sub="ARM64"
                tile={TILE.flatpak}
                mark={flatpakMark}
                onPress={() => Linking.openURL(DOWNLOADS.flatpakArm)}
              />
            </ReadmeRow>
          </View>
          <VersionLine version={version} />
        </Section>
      </OnTile>

      {/* GlimStone's Info tile: Version, Components, Help and About. The
          versions stand in the first two cards and nowhere else. */}
      <OnTile section="version">
        <VersionSection words={words} version={version ?? appVersion} state={updates} hue={0} />
      </OnTile>

      <OnTile section="components">
        <ComponentsSection
          words={words}
          rows={toolRows(built, {
            rclone: t("info.rcloneHint"),
            age: t("info.ageHint"),
            parleyport: t("info.parleyportHint"),
            yggdrasil: t("info.yggdrasilHint"),
          })}
          hue={1}
        />
      </OnTile>

      <OnTile section="help">
        <Section title={t("info.help")} hint={t("problems.hint")} hue={2}>
          <Body>{t("about.report")}</Body>
          <ReadmeRow>
            <ReadmeButton
              label={t("about.repo")}
              tile={TILE.github}
              mark={(lit, ink) => <DonateMark name="github" scheme={scheme} ink={lit ? ink : undefined} />}
              onPress={() => Linking.openURL(REPO)}
            />
            <ReadmeButton
              label={t("about.discord")}
              tile={TILE.discord}
              mark={(lit, ink) => (
                <BrandMark
                  name="IconDiscord"
                  width={32}
                  height={25}
                  scheme={scheme}
                  lit={lit ? { ink, cut: TILE.discord.color } : undefined}
                />
              )}
              onPress={() => Linking.openURL(DISCORD)}
            />
            {/* The manual is the README's docs button, its book in the
                README's yellow, and the book opens under the finger. */}
            <ReadmeButton
              label={t("phone.manual")}
              sub={t("action.open")}
              tile={TILE.docs}
              mark={(lit, ink) => <ManualMark open={lit} ink={lit ? ink : BRAND[scheme].docs} />}
              onPress={() => Linking.openURL(MANUAL)}
            />
            {/* The report goes with an issue on GitHub, so it lights up beside
                it. It is copied rather than downloaded, ready to paste. */}
            <ReadmeButton
              label={t("info.bugReport")}
              sub={reportCopied ? t("problems.copied") : t("problems.copy")}
              tile={TILE.github}
              mark={(lit, ink) => <Glyph name="IconDiagnostics" color={lit ? ink : p.text} />}
              confirm={reported}
              onPress={() =>
                // The line changes only once the copy has landed.
                void engine.copy(report).then(
                  () => {
                    setReportCopied(true);
                    setReported((n) => n + 1);
                  },
                  () => {},
                )
              }
            />
          </ReadmeRow>
        </Section>
      </OnTile>

      {/* GlimStone's About card: who made it and the ways to give, then the
          privacy policy. The title counts the taps for the loop egg, being the
          only part of the card with no other action. */}
      <OnTile section="about">
        <Section title={t("about.title")} hue={3} onTitlePress={loop.tap}>
          {loop.mark}
          <Body>{t("about.body")}</Body>

          <Body>{t("about.coffee")}</Body>
          {/* The README's give buttons, a blank line below the sentence above,
              since they are the loudest row on the card. Brand marks are passed
              explicitly, never matched from the label key. */}
          <ReadmeRow style={styles.give}>
            <ReadmeButton
              label={t("about.coffeeButton")}
              art
              tile={TILE.coffee}
              mark={(lit, ink) => <CoffeeArt cup={lit ? ink : BRAND[scheme].coffee} ink={ink} />}
              onPress={() => Linking.openURL(COFFEE)}
            />
            <ReadmeButton
              label={t("about.paypal")}
              tile={TILE.paypal}
              mark={(lit, ink) => <DonateMark name="paypal" scheme={scheme} ink={lit ? ink : undefined} />}
              onPress={() => Linking.openURL(PAYPAL)}
            />
            <ReadmeButton
              label={t("about.crypto")}
              tile={TILE.bitcoin}
              mark={(lit, ink) => <DonateMark name="bitcoin" scheme={scheme} ink={lit ? ink : undefined} />}
              onPress={() => setCrypto(true)}
            />
          </ReadmeRow>

          <Caption>
            <Text accessibilityRole="link" onPress={() => Linking.openURL(PRIVACY)} style={{ color: accentInk }}>
              {t("phone.privacy")}
            </Text>
          </Caption>
        </Section>
      </OnTile>

      {/* Quiet, with a glyph and no red: the question it asks is the warning. */}
      <OnTile section="danger">
        <Section title={t("danger.title")} hue={6}>
          <View style={styles.actions}>
            <Button
              label={t("danger.removeAll")}
              glyph="IconTrash"
              busy={removing}
              shake={removeFailed}
              onPress={() => void removeAll()}
            />
          </View>
        </Section>
      </OnTile>

      {crypto ? <CryptoDonate onClose={() => setCrypto(false)} /> : null}

      {/* One picker for every colour row, applying the colour live during the drag. */}
      {editing ? (
        <ColorPicker
          visible
          initial={editing.hex}
          onPick={(hex) => {
            if (editing.kind === "accent") {
              setAppearance({ accent: hex });
            } else if (editing.kind === "tone") {
              setAppearance({ tone: hex });
            } else {
              const next = [...palette];
              next[editing.index] = hex;
              setAppearance({ palette: next });
            }
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Page>
  );

  // Beside the side bar, the web's Settings: the navigation in a column and
  // the page picked in it beside. Sync, Targets, Instances and Pairing are
  // screens of their own on the phone and show whole. The page keeps its
  // place in the tree either way, so turning the tablet keeps where it was
  // scrolled to. A phone's page is the one its row opened, even before the
  // engine has said whether it offers it.
  const shown = !frame.wide && opened ? opened : shownTile(tiles, picked ?? opened);
  const screen = frame.wide ? tiles.find((tile) => tile.id === shown)?.screen : undefined;
  const pane = useMemo(() => (frame.wide ? { wide: true, width: paneWidth(frame.width), fill: true } : frame), [frame]);

  if (!frame.wide && opened === null) {
    return (
      <SettingsRoot
        groups={groups}
        onOpen={(tile) => (tile.screen ? nav.navigate(tile.screen) : nav.navigate("SettingsPage", { tile: tile.id }))}
      />
    );
  }

  return (
    <View style={frame.wide ? styles.besideNav : styles.fill}>
      {frame.wide ? <SettingsColumn groups={groups} shown={shown} onPick={setPicked} /> : null}
      <FrameProvider value={pane}>
        <View style={styles.fill}>
          <ShownTile.Provider value={shown}>
            {screen === "Sync" ? (
              <SyncSettings />
            ) : screen === "TargetList" ? (
              <Targets />
            ) : screen === "Instances" ? (
              <Instances />
            ) : screen === "Pairing" ? (
              <Pairing />
            ) : (
              page
            )}
          </ShownTile.Provider>
        </View>
      </FrameProvider>
    </View>
  );
}

/** The page on show, whose cards alone are drawn. */
const ShownTile = createContext<TileId>("general");

/** A card of the settings, drawn on the page it belongs to. */
function OnTile({ section, children }: { section: SectionId; children: ReactNode }) {
  return SECTION_TILE[section] === useContext(ShownTile) ? children : null;
}

/**
 * The release the download buttons above it give, as a link where the version
 * is a plain release number.
 */
function VersionLine({ version }: { version: string | null }) {
  const { t } = useT();
  const { accentInk } = useTheme();
  if (!version) return null;
  const label = `${t("about.version")} ${version.replace(/^v/, "")}`;
  if (!isRelease(version)) return <Caption>{label}</Caption>;
  return (
    <Caption>
      <Text onPress={() => Linking.openURL(releaseUrl(version))} style={[styles.link, { color: accentInk }]}>
        {label}
      </Text>
    </Caption>
  );
}

// The notification permission goes through React Native's PermissionsAndroid.
// It exists from Android 13; below that notifications are always allowed.
const POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS" as const;

export async function notificationsGranted(): Promise<boolean> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 33) return true;
  try {
    return await PermissionsAndroid.check(POST_NOTIFICATIONS as never);
  } catch {
    return false;
  }
}

export async function askNotifications(): Promise<boolean> {
  if (Platform.OS !== "android" || Number(Platform.Version) < 33) return true;
  try {
    const answer = await PermissionsAndroid.request(POST_NOTIFICATIONS as never);
    return answer === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** Whether a version stamp names a release rather than a build after one. */
function isRelease(version: string | null): version is string {
  return Boolean(version && /^v?\d+\.\d+\.\d+$/.test(version));
}

/**
 * Returns the release page for a version stamp. The stamp comes from
 * `git describe`, so a build after a tag (`v0.7.0-47-g7b39f19`) has no page of
 * its own and gets the releases list.
 */
function releaseUrl(version: string | null): string {
  if (isRelease(version)) return `${REPO}/releases/tag/${version.startsWith("v") ? version : `v${version}`}`;
  return `${REPO}/releases`;
}

/**
 * Shizuku's own download page, which lists Google Play, F-Droid and GitHub,
 * so the F-Droid build sends nobody to Play.
 */
const SHIZUKU_DOWNLOAD = "https://shizuku.rikka.app/download/";

/** A command name or an absolute path, either without spaces. */
const SU_COMMAND = /^(\/[^\s/]+)+$|^[^\s/]+$/;

/**
 * The line under the Android/data way: what it can do or why it cannot,
 * then why a way is dimmed where that is not already said.
 */
function appDataSaid(state: Exclude<AppDataState, "off">, ways: Pick<AppData, "root" | "shizuku">, t: T): string {
  const said = [stateSaid(state, t)];
  if (!ways.root && state !== "noSu" && state !== "noWay") said.push(t("phone.appDataNoSu"));
  if (!ways.shizuku && state !== "noShizuku" && state !== "noWay") said.push(t("phone.appDataNoShizuku"));
  return said.join(" ");
}

/** The line under the Root target's switch: what it does or why it cannot. */
function rootTargetSaid(state: Exclude<RootTargetState, "off">, t: T): string {
  switch (state) {
    case "root":
      return t("phone.rootTargetOn");
    case "failed":
      return t("phone.rootTargetFailed");
    default:
      return stateSaid(state, t);
  }
}

function stateSaid(state: Exclude<AppDataState, "off">, t: T): string {
  switch (state) {
    case "root":
      return t("phone.appDataRoot");
    case "shizuku":
      return t("phone.appDataShizuku");
    case "noWay":
      return t("phone.appDataNoWay");
    case "noSu":
      return t("phone.appDataNoSu");
    case "rootDenied":
      return t("phone.appDataRootDenied");
    case "noShizuku":
      return t("phone.appDataNoShizuku");
    case "shizukuStopped":
      return t("phone.appDataStopped");
    case "shizukuDenied":
      return t("phone.appDataDenied");
    case "failed":
      return t("phone.appDataFailed");
  }
}

function langName(code: string): string {
  // Required lazily; LANGUAGES is all this needs from the module.
  const { LANGUAGES } = require("../i18n") as typeof import("../i18n");
  return LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

/** The flag's country code for a language, empty for one the app does not list. */
function langFlag(code: string): string {
  const { LANGUAGES } = require("../i18n") as typeof import("../i18n");
  return LANGUAGES.find((l) => l.code === code)?.flag ?? "";
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  besideNav: { flex: 1, flexDirection: "row" },
  // Wraps, or a row of three buttons clips the last one on a narrow phone.
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  axisRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm },
  axisName: { flexDirection: "row", alignItems: "center", gap: space.sm },
  axisRowInner: { flexDirection: "row", alignItems: "center", gap: space.md, flex: 1 },
  dimmed: { opacity: 0.4 },
  resetOrder: { flexDirection: "row" },
  // The key-control height, as the fields and buttons further down.
  language: { minHeight: TOUCH, gap: space.md },
  languageName: { flex: 1, fontSize: text.body },
  flag: { fontSize: text.title },
  link: { fontVariant: ["tabular-nums"] },
  // The README buttons' own gap, 13 on the README's 16.
  readmeRows: { gap: README_GAP },
  // A blank line of the card's text above and below.
  give: { marginVertical: text.body * 1.5 },
  // Shares the width left after the label equally, so all swatches fit on
  // one line at any width.
  swatches: { flex: 1, flexDirection: "row", alignItems: "center", gap: 2, justifyContent: "flex-end" },
});

const TONE_KEY = { neutral: "look.toneNeutral", soft: "look.toneSoft", strong: "look.toneStrong" } as const;

const TONE_GLYPH = { neutral: "IconToneNeutral", soft: "IconToneSoft", strong: "IconToneStrong" } as const;
