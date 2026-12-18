import {
  CommonActions,
  NavigationContainer,
  DarkTheme,
  DefaultTheme,
  type ParamListBase,
  type RouteProp,
} from "@react-navigation/native";
import {
  createMaterialTopTabNavigator,
  type MaterialTopTabBarProps,
} from "@react-navigation/material-top-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Animated,
  AppState,
  I18nManager,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { I18nProvider, useT } from "./src/i18n";
import {
  BAR,
  morePlaces,
  railCurrent,
  railPlaces,
  type BarPlace,
  type ConflictsStack,
  type HistoryStack,
  type JobsStack,
  type MorePlace,
  type MoreStack,
  type OverviewStack,
  type RailCount,
  type RailPlace,
} from "./src/nav";
import { FrameProvider } from "./src/frame";
import { GUTTER, railWidth, sceneBox, sceneWidth, sideBarShown, titleRow } from "./src/layout";
import { FIRST_TITLE, TitleMark } from "./src/titleBar";
import { History } from "./src/screens/History";
import { Instances } from "./src/screens/Instances";
import { Dupes } from "./src/screens/Dupes";
import { JobEdit } from "./src/screens/JobEdit";
import { Jobs } from "./src/screens/Jobs";
import { Language } from "./src/screens/Language";
import { Overview } from "./src/screens/Overview";
import { Pairing } from "./src/screens/Pairing";
import { Plan } from "./src/screens/Plan";
import { Settings } from "./src/screens/Settings";
import { SyncSettings } from "./src/screens/SyncSettings";
import { TargetEdit } from "./src/screens/TargetEdit";
import { addTitle, TargetPick } from "./src/screens/TargetPick";
import { VpnEdit } from "./src/screens/VpnEdit";
import { VpnPick } from "./src/screens/VpnPick";
import { VpnWifi } from "./src/screens/VpnWifi";
import { Targets } from "./src/screens/Targets";
import { Trash } from "./src/screens/Trash";
import { TrashAll } from "./src/screens/TrashAll";
import { Anomalies } from "./src/screens/Anomalies";
import { Conflicts } from "./src/screens/Conflicts";
import { askNotifications, notificationsGranted } from "./src/screens/Settings";
import { useDiscoWalk } from "./src/disco";
import { springOf, useMotion } from "./src/motion";
import { arrivalDelay } from "./src/motionNative";
import { loadAppearance, useAppearance } from "./src/settings";
import { pluginLook } from "./src/pluginLook";
import { tileLabel } from "./src/settingsTiles";
import { useSystemTones, watchSystemAccent } from "./src/systemAccent";
import { radiusFor, space, text, TOUCH } from "./src/theme";
import { Glyph } from "./src/glyphs";
import { Badge, Body, Button, Heading, Press, Screen, usePress, useSideRoom, useTheme } from "./src/ui";
import { engine } from "./src/engine";
import { useEngine } from "./src/useEngine";
import { useWaiting, WaitingProvider } from "./src/waiting";

// Four places on the bar and More for the rest, the overview first while it is
// switched on and Settings in its place otherwise. Each tab has its own stack, so
// back returns within the tab. The tabs use the material top tab navigator
// with its bar at the bottom, because the bottom tab navigator has no pager to
// swipe between pages; swiping is off once a tab has left its root screen,
// where a sideways drag belongs to the screen.
const Tabs = createMaterialTopTabNavigator();
const OverviewNav = createNativeStackNavigator<OverviewStack>();
const JobsNav = createNativeStackNavigator<JobsStack>();
const ConflictsNav = createNativeStackNavigator<ConflictsStack>();
const HistoryNav = createNativeStackNavigator<HistoryStack>();
const MoreNav = createNativeStackNavigator<MoreStack>();

export default function App() {
  // Loaded before the first paint, so nothing flashes in the wrong theme.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    loadAppearance().finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <I18nProvider>
        <Shell />
      </I18nProvider>
    </SafeAreaProvider>
  );
}

function Shell() {
  const { p, scheme, accent, barLabels } = useTheme();
  const { t, settled, load } = useT();
  const { state, log, retry } = useEngine(t);

  useEffect(() => {
    if (state === "ready" && !settled) void load().catch(() => {});
  }, [state, settled, load]);
  const look = useAppearance();
  useDiscoWalk();
  useEffect(() => watchSystemAccent(), []);
  const tones = useSystemTones();
  const handed = JSON.stringify(pluginLook(look, tones, radiusFor(look.shape).card));
  useEffect(() => {
    engine.setLook(handed).catch(() => {});
  }, [handed]);

  // The optional lock gates the whole app, since the job list alone shows
  // every synced path. It closes again after AWAY_MS in the background.
  const [locked, setLocked] = useState(look.lock);
  // Whether the phone's prompt was closed without unlocking, which is when
  // the locked screen has something to say.
  const [refused, setRefused] = useState(false);
  const left = useRef(0);
  // A newer prompt settles the one before it, which must not show the
  // locked screen behind the one still open.
  const asked = useRef(0);

  const unlock = useCallback(() => {
    const ask = ++asked.current;
    const answered = (ok: boolean) => {
      if (ok) setLocked(false);
      else if (ask === asked.current) setRefused(true);
    };
    setRefused(false);
    engine
      .confirmDeviceLock(t("settings.locked"), t("settings.lockHint"))
      .then(answered, () => answered(false));
  }, [t]);

  useEffect(() => {
    // Switching the lock on takes effect the next time the app is left.
    if (!look.lock) setLocked(false);
  }, [look.lock]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") {
        if (look.lock && left.current && Date.now() - left.current > AWAY_MS) setLocked(true);
        left.current = 0;
      } else if (next === "background") {
        left.current = Date.now();
      }
    });
    return () => sub.remove();
  }, [look.lock]);

  // A locked app opens straight into the phone's own unlock dialog.
  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  // A wide window trades the bar for the web's side bar. The navigator stays
  // the same either way, so turning the tablet keeps every tab's stack and
  // scroll position; only where the bar stands and how wide the pages are
  // change.
  const window = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const wide = sideBarShown(window.width);
  const scene = sceneWidth(window.width, railWidth(barLabels), I18nManager.isRTL ? inset.right : inset.left);
  const frame = useMemo(() => ({ wide, width: wide ? scene : window.width }), [wide, scene, window.width]);

  // So the navigator's own chrome uses GlimStone's colours.
  const base = scheme === "light" ? DefaultTheme : DarkTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: accent,
      background: p.background,
      card: p.surface,
      text: p.text,
      border: p.border,
      notification: accent,
    },
  };

  // A tab's first page carries the app's mark where a page opened from it
  // has its back arrow. Beside the side bar, which carries the mark, the
  // first page has no title row at all.
  // A page opened from the settings on a phone leads back with the link it
  // starts with, so its title row carries no second way back.
  const header = ({ navigation, route }: { navigation: { getState(): { routes: { key: string; name: string }[] } }; route: { key: string } }) => {
    const routes = navigation.getState().routes;
    const at = routes.findIndex((r) => r.key === route.key);
    const first = at === 0;
    const title = titleRow(wide, first, inset.top);
    return {
      headerShown: title.shown,
      headerBackVisible: !wide && at > 0 && routes[at - 1]?.name === "SettingsHome" ? false : undefined,
      headerStyle: { backgroundColor: p.background },
      headerTitleStyle: { color: p.text, fontSize: first ? FIRST_TITLE.size : text.status, fontWeight: "600" },
      headerTintColor: p.text,
      headerShadowVisible: false,
      headerLeft: first && !wide ? () => <TitleMark /> : undefined,
      contentStyle: { backgroundColor: p.background, paddingTop: title.top },
    } as const;
  };

  // Asks for the notification permission once the engine is up; the settings
  // screen covers a later change of mind.
  useEffect(() => {
    if (state !== "ready") return;
    let gone = false;
    notificationsGranted().then((has) => {
      if (!gone && !has) void askNotifications();
    });
    return () => {
      gone = true;
    };
  }, [state]);

  if (locked) return <Locked refused={refused} onUnlock={unlock} />;

  if (state !== "ready" || !settled) return <Waiting state={state} log={log} onRetry={retry} />;

  return (
    <WaitingProvider>
      <FrameProvider value={frame}>
        <StatusBar style={scheme === "light" ? "dark" : "light"} />
        <NavigationContainer theme={navTheme}>
          <Tabs.Navigator
            // The side bar goes before the pager in a row, which in a right to
            // left language puts it on the right as the web's rail is. The pager
            // keeps its place among the navigator's children whichever way the
            // bar stands, so it is never mounted afresh.
            tabBarPosition={wide ? "top" : "bottom"}
            style={wide ? styles.besideBar : undefined}
            screenOptions={({ route }) => ({
              // A sideways swipe, or a slide through every page between two
              // places, belongs to the phone's pager and not to a side bar.
              swipeEnabled: !wide && !deeperThanRoot(route),
              animationEnabled: !wide,
              sceneStyle: sceneBox(wide, scene, inset.bottom),
              // TabBar draws the floating bar itself; the navigator's own bar
              // only keeps its reserved height.
              tabBarStyle: {
                backgroundColor: "transparent",
                borderTopWidth: 0,
                elevation: 0,
              },
            })}
            tabBar={(props) => (wide ? <SideBar {...props} /> : <TabBar {...props} />)}
          >
            {/* The first tab is where the app opens, so without the overview it opens on the jobs. */}
            {look.overviewOnBar ? (
              <Tabs.Screen name="OverviewTab" options={{ title: t("nav.overview") }}>
                {() => (
                  <OverviewNav.Navigator screenOptions={header}>
                    <OverviewNav.Screen name="OverviewHome" component={Overview} options={{ title: t("nav.overview") }} />
                    <OverviewNav.Screen name="Anomalies" component={Anomalies} options={{ title: t("nav.anomalies") }} />
                    <OverviewNav.Screen name="TrashAll" component={TrashAll} options={{ title: t("nav.trash") }} />
                  </OverviewNav.Navigator>
                )}
              </Tabs.Screen>
            ) : null}

            <Tabs.Screen name="JobsTab" options={{ title: t("nav.jobs") }}>
              {() => (
                <JobsNav.Navigator screenOptions={header}>
                  {/* The list draws its own title row, which carries Filter and Sort. */}
                  <JobsNav.Screen name="JobList" component={Jobs} options={{ title: t("jobs.title"), headerShown: false }} />
                  {/* Opening and editing a job share one screen under two route names. */}
                  <JobsNav.Screen name="JobDetail" component={JobEdit} options={{ title: "" }} />
                  <JobsNav.Screen
                    name="JobEdit"
                    component={JobEdit}
                    options={({ route }) => ({
                      title: route.params?.name ? t("edit.editJob") : t("edit.add"),
                    })}
                  />
                  <JobsNav.Screen name="Plan" component={Plan} options={{ title: t("preview.title") }} />
                  <JobsNav.Screen name="Anomalies" component={Anomalies} options={{ title: t("nav.anomalies") }} />
                  <JobsNav.Screen name="Trash" component={Trash} options={{ title: t("nav.trash") }} />
                  <JobsNav.Screen name="Dupes" component={Dupes} options={{ title: t("jobs.dupes") }} />
                </JobsNav.Navigator>
              )}
            </Tabs.Screen>

            <Tabs.Screen name="ConflictsTab" options={{ title: t("nav.conflicts") }}>
              {() => (
                <ConflictsNav.Navigator screenOptions={header}>
                  <ConflictsNav.Screen
                    name="ConflictList"
                    component={Conflicts}
                    options={{ title: t("nav.conflicts") }}
                  />
                </ConflictsNav.Navigator>
              )}
            </Tabs.Screen>

            <Tabs.Screen name="HistoryTab" options={{ title: t("nav.history") }}>
              {() => (
                <HistoryNav.Navigator screenOptions={header}>
                  <HistoryNav.Screen name="RunList" component={History} options={{ title: t("history.title") }} />
                </HistoryNav.Navigator>
              )}
            </Tabs.Screen>

            {/* The places behind More share one tab. Picking one makes it the
                stack's first screen, so back from a target's form returns to
                the targets, and a swipe from History lands where More last led. */}
            <Tabs.Screen name="MoreTab" options={{ title: t("more.title") }}>
              {() => (
                <MoreNav.Navigator screenOptions={header}>
                  <MoreNav.Screen name="TrashAll" component={TrashAll} options={{ title: t("nav.trash") }} />
                  <MoreNav.Screen name="TargetList" component={Targets} options={{ title: t("nav.targets") }} />
                  <MoreNav.Screen
                    name="TargetPick"
                    component={TargetPick}
                    options={({ route }) => ({ title: t(addTitle(route.params?.group)) })}
                  />
                  <MoreNav.Screen name="TargetEdit" component={TargetEdit} options={{ title: t("action.edit") }} />
                  <MoreNav.Screen name="Instances" component={Instances} options={{ title: t("nav.instances") }} />
                  <MoreNav.Screen name="Anomalies" component={Anomalies} options={{ title: t("nav.anomalies") }} />
                  <MoreNav.Screen name="SettingsHome" component={Settings} options={{ title: t("nav.settings") }} />
                  <MoreNav.Screen
                    name="SettingsPage"
                    component={Settings}
                    options={({ route }) => ({ title: t(tileLabel(route.params.tile)) })}
                  />
                  <MoreNav.Screen name="Language" component={Language} options={{ title: t("look.language") }} />
                  <MoreNav.Screen name="Sync" component={SyncSettings} options={{ title: t("settings.sync") }} />
                  <MoreNav.Screen name="Pairing" component={Pairing} options={{ title: t("settings.pairing") }} />
                  <MoreNav.Screen name="VpnPick" component={VpnPick} options={{ title: t("vpn.pick") }} />
                  <MoreNav.Screen name="VpnEdit" component={VpnEdit} options={{ title: t("vpn.setUp") }} />
                  <MoreNav.Screen name="VpnWifi" component={VpnWifi} options={{ title: t("vpn.wifi.title") }} />
                </MoreNav.Navigator>
              )}
            </Tabs.Screen>
          </Tabs.Navigator>
        </NavigationContainer>
      </FrameProvider>
    </WaitingProvider>
  );
}

/** The bar's fixed height; see the segment style. */
const BAR_H = 48;

/**
 * The bottom bar, drawn by hand because react-navigation's bar cannot follow
 * the label setting, fill the current tab, or centre a glyph when no label is
 * drawn. It is a card inset from the edges, with four equal places and More,
 * which opens the rest as buttons of their own. Without the overview, Settings
 * leaves them for the fourth place, as on the web.
 */
function TabBar({ state, navigation }: MaterialTopTabBarProps) {
  const { p, corners, edge } = useTheme();
  const { t } = useT();
  const { running, conflicts } = useWaiting();
  const { overviewOnBar } = useAppearance();
  const inset = useSafeAreaInsets();
  const [moreOpen, setMoreOpen] = useState(false);
  const current = state.routes[state.index]?.name;
  const places = BAR.filter((place) => place.tab !== "OverviewTab" || overviewOnBar);
  const settingsOnBar = !overviewOnBar;
  const moreFirst = firstOnMore(state);
  const onSettings = current === "MoreTab" && moreFirst === "SettingsHome";
  const counts: Record<BarPlace["tab"], number | null> = {
    OverviewTab: null,
    JobsTab: running,
    ConflictsTab: conflicts,
    HistoryTab: null,
  };
  // Clear of the gesture bar, with a floor for phones with buttons.
  const below = Math.max(inset.bottom, space.sm);
  // As wide as the page's column, so on a tablet the places stay together.
  const room = useSideRoom(space.md);

  const moves = tabMoves(state, navigation);
  const go = moves.go;
  const openMore = (screen: MorePlace["screen"]) => {
    setMoreOpen(false);
    moves.openMore(screen);
  };

  return (
    <View>
      {/* The app's ground under the bar, or Android's near-white window
          background shows through around it. */}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: p.background }]} />
      <View style={[styles.bar, { backgroundColor: p.surface, ...corners.pill, marginHorizontal: room, marginBottom: below }, edge]}>
        <View style={styles.well}>
          {places.map((place, index) => (
            <BarSegment
              key={place.tab}
              label={t(place.label)}
              glyph={place.glyph}
              index={index}
              on={!moreOpen && current === place.tab}
              count={counts[place.tab]}
              onPress={() => go(place.tab)}
            />
          ))}
          {settingsOnBar ? (
            <BarSegment
              label={t("nav.settings")}
              glyph="IconGear"
              index={places.length}
              on={!moreOpen && onSettings}
              onPress={() => openMore("SettingsHome")}
            />
          ) : null}
          {/* Filled while its column is open, since that is where the person is. */}
          <BarSegment
            label={t("more.title")}
            glyph="IconMore"
            index={places.length + (settingsOnBar ? 1 : 0)}
            on={moreOpen || (current === "MoreTab" && !(settingsOnBar && onSettings))}
            onPress={() => setMoreOpen(true)}
          />
        </View>
      </View>
      <MoreColumn
        open={moreOpen}
        above={below + BAR_H + 6}
        settingsOnBar={settingsOnBar}
        onClose={() => setMoreOpen(false)}
        onPick={openMore}
      />
    </View>
  );
}

/** The screen More opened on, which tells the places behind it apart. */
function firstOnMore(state: MaterialTopTabBarProps["state"]): string | undefined {
  const moreTab = state.routes.find((r) => r.name === "MoreTab");
  return (moreTab?.state as { routes?: { name: string }[] } | undefined)?.routes?.[0]?.name;
}

/** Moving to a tab, and to a place behind More, for both the bar and the side bar. */
function tabMoves(state: MaterialTopTabBarProps["state"], navigation: MaterialTopTabBarProps["navigation"]) {
  const go = (name: string) => {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
    if (!event.defaultPrevented) navigation.navigate(name);
  };

  // The picked place replaces whatever More held, rather than piling up on it.
  const openMore = (screen: MorePlace["screen"]) => {
    const at = state.routes.findIndex((r) => r.name === "MoreTab");
    // Handed over as a partial state, so the router fills in the rest.
    const partial = {
      index: at,
      routes: state.routes.map((r, i) => ({
        key: r.key,
        name: r.name,
        params: r.params,
        state: i === at ? { routes: [{ name: screen }] } : r.state,
      })),
    };
    navigation.dispatch(CommonActions.reset(partial as Parameters<typeof CommonActions.reset>[0]));
  };

  const open = (place: RailPlace) => ("tab" in place.go ? go(place.go.tab) : openMore(place.go.more));
  return { go, openMore, open };
}

/**
 * The web's navigation rail for a wide window, a card with the gutter around
 * it. The current place is filled like the bar's; with the bar set to glyphs
 * it narrows to the web's glyph rail.
 */
function SideBar({ state, navigation }: MaterialTopTabBarProps) {
  const { p, corners, barLabels, edge } = useTheme();
  const { t } = useT();
  const waiting = useWaiting();
  const { overviewOnBar, instancesInMore } = useAppearance();
  const inset = useSafeAreaInsets();
  const places = railPlaces({ overview: overviewOnBar, anomalies: waiting.anomaliesOn !== false, instances: instancesInMore });
  const lit = railCurrent(places, state.routes[state.index]?.name, firstOnMore(state));
  const moves = tabMoves(state, navigation);
  const narrow = barLabels === "glyph";
  const counts: Record<RailCount, number | null> = {
    running: waiting.running,
    conflicts: waiting.conflicts,
    trash: waiting.trash,
    findings: waiting.findings?.length ?? null,
  };
  const list = places.filter((place) => !place.footer);
  const foot = places.filter((place) => place.footer);
  const entry = (place: RailPlace, index: number) => (
    <RailEntry
      key={place.key}
      label={t(place.label)}
      glyph={place.glyph}
      index={index}
      on={lit === place.key}
      count={place.count ? counts[place.count] : null}
      narrow={narrow}
      onPress={() => moves.open(place)}
    />
  );
  const home = list[0];

  return (
    // The app's ground around the card, or Android's window background
    // shows through the gutter.
    <View
      style={{
        backgroundColor: p.background,
        paddingTop: inset.top + GUTTER,
        paddingBottom: inset.bottom + GUTTER,
        paddingStart: (I18nManager.isRTL ? inset.right : inset.left) + GUTTER,
      }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={[styles.rail, { width: railWidth(barLabels), backgroundColor: p.surface, ...corners.card }, edge]}
        contentContainerStyle={styles.railInside}
      >
        {/* Like the web's logo, it leads to the first place. */}
        <Press
          accessibilityRole="button"
          accessibilityLabel="ArrowLoop"
          onPress={() => home && moves.open(home)}
          android_ripple={{ color: p.hover }}
          style={[narrow ? styles.railHeadNarrow : styles.railHead, corners.card]}
        >
          <Image source={MARK} style={narrow ? styles.railMarkNarrow : styles.railMark} accessibilityIgnoresInvertColors />
          {narrow ? null : <Text style={[styles.wordmark, { color: p.text }]}>ArrowLoop</Text>}
        </Press>
        <View style={[styles.railList, narrow ? styles.railListNarrow : null]}>{list.map((place, i) => entry(place, i))}</View>
        <View style={[styles.railFoot, narrow ? styles.railListNarrow : null]}>
          {foot.map((place, i) => entry(place, list.length + i))}
        </View>
      </ScrollView>
    </View>
  );
}

/** One row of the side bar, as the web rail draws it. */
function RailEntry({
  label,
  glyph,
  index,
  on,
  count,
  narrow,
  onPress,
}: {
  label: string;
  glyph: string;
  index: number;
  on: boolean;
  count: number | null;
  narrow: boolean;
  onPress: () => void;
}) {
  const { p, corners, barLabels, selection } = useTheme();
  const press = usePress();
  const chosen = selection(index);
  const showGlyph = barLabels !== "text";
  const badge = count ? (
    <View style={[styles.count, narrow ? null : styles.railCount, { backgroundColor: p.surface3, ...corners.pill }]}>
      <Text style={[styles.countText, { color: p.text }]}>{count}</Text>
    </View>
  ) : null;
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={on ? { selected: true } : {}}
      accessibilityLabel={count ? `${label}, ${count}` : label}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      android_ripple={{ color: p.hover }}
      style={[
        styles.railRow,
        narrow ? styles.railRowNarrow : null,
        {
          ...corners.pill,
          ...(on ? chosen.fill : { backgroundColor: "transparent" }),
          opacity: press.dim,
          transform: [{ scale: press.scale }],
        },
      ]}
    >
      {showGlyph ? (
        <View>
          {/* A resting glyph steps back, so the words carry the rail. */}
          <Glyph name={glyph} color={on ? chosen.glyph : p.textMuted} size={20} />
          {narrow ? badge : null}
        </View>
      ) : null}
      {narrow ? null : (
        <Text numberOfLines={1} style={[styles.railText, on ? { color: chosen.ink, fontWeight: "600" } : { color: p.text }]}>
          {label}
        </Text>
      )}
      {narrow ? null : badge}
    </AnimatedPressable>
  );
}

/**
 * One place on the bar. The current one is filled in its palette position,
 * or with the accent without the rainbow, with its glyph and its word in the
 * fill's ink. A count stands grey at the glyph's corner.
 */
function BarSegment({
  label,
  glyph,
  index,
  on,
  count,
  onPress,
}: {
  label: string;
  glyph: string;
  index: number;
  on: boolean;
  count?: number | null;
  onPress: () => void;
}) {
  // The bar has its own label setting.
  const { p, corners, barLabels, selection } = useTheme();
  const press = usePress();
  const showGlyph = barLabels !== "text";
  const showWord = barLabels !== "glyph";
  const chosen = selection(index);
  const ink = on ? chosen.ink : p.textSub;
  const badge = count ? (
    <View style={[styles.count, { backgroundColor: p.surface3, ...corners.pill }]}>
      <Text style={[styles.countText, { color: p.text }]}>{count}</Text>
    </View>
  ) : null;

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={on ? { selected: true } : {}}
      accessibilityLabel={count ? `${label}, ${count}` : label}
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      android_ripple={{ color: p.hover }}
      style={[
        styles.segment,
        {
          ...corners.pill,
          ...(on ? chosen.fill : { backgroundColor: "transparent" }),
          opacity: press.dim,
          transform: [{ scale: press.scale }],
        },
      ]}
    >
      {showGlyph ? (
        <View>
          <Glyph name={glyph} color={on ? chosen.glyph : ink} size={20} />
          {badge}
        </View>
      ) : null}
      {showWord ? (
        <View>
          <Text
            numberOfLines={1}
            // Shrinks rather than truncates, like the horizontal selector.
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            style={[styles.tabText, { color: ink }, on ? styles.chosenText : null]}
          >
            {label}
          </Text>
          {showGlyph ? null : badge}
        </View>
      ) : null}
    </AnimatedPressable>
  );
}

/**
 * The places that do not fit on the bar, each a button of its own in a column
 * standing just above More, the last place nearest the thumb. A tap outside or
 * Android's back closes it, as it closes a card's menu.
 */
function MoreColumn({
  open,
  above,
  settingsOnBar,
  onClose,
  onPick,
}: {
  open: boolean;
  /** How far the bar reaches up from the bottom edge. */
  above: number;
  /** Whether Settings has a place on the bar, which keeps it out of the column. */
  settingsOnBar: boolean;
  onClose: () => void;
  onPick: (screen: MorePlace["screen"]) => void;
}) {
  const { p, corners } = useTheme();
  const { t } = useT();
  const { ms } = useMotion();
  const { findings, trash, anomaliesOn } = useWaiting();
  const { instancesInMore } = useAppearance();
  const room = useSideRoom(space.md);
  const counts: Record<MorePlace["screen"], number | null> = {
    TrashAll: trash,
    TargetList: null,
    Instances: null,
    Anomalies: findings?.length ?? null,
    SettingsHome: null,
  };
  const held = findings?.some((f) => f.held) ?? false;
  const places = morePlaces({ anomalies: anomaliesOn !== false, instances: instancesInMore, settings: !settingsOnBar });

  return (
    <Modal visible={open} transparent animationType={ms.fade ? "fade" : "none"} onRequestClose={onClose}>
      {/* In line with the More slot, which sits inside the bar by its padding. */}
      <Pressable
        style={[styles.ground, { backgroundColor: p.scrim, paddingEnd: room + styles.bar.padding, paddingBottom: above }]}
        onPress={onClose}
      >
        {places.map((place, index) => {
          const count = counts[place.screen];
          return (
            <Rise key={place.screen} fromBar={places.length - 1 - index}>
              <Press
                accessibilityRole="button"
                onPress={() => onPick(place.screen)}
                android_ripple={{ color: p.hover }}
                style={[styles.pill, { backgroundColor: p.surface, ...corners.pill }]}
              >
                <Glyph name={place.glyph} color={p.textSub} size={20} />
                <Text style={[styles.pillText, { color: p.text }]} numberOfLines={1}>
                  {t(place.label)}
                </Text>
                {count ? (
                  <Badge label={String(count)} tone={place.screen === "Anomalies" && held ? "warn" : "neutral"} />
                ) : null}
              </Press>
            </Rise>
          );
        })}
      </Pressable>
    </Modal>
  );
}

/**
 * A button of the More column rising out of the bar, the ones nearer it first.
 * It travels as far as the motion level lets a card, so at off it stands at once.
 */
function Rise({ fromBar, children }: { fromBar: number; children: ReactNode }) {
  const { ms } = useMotion();
  const v = useRef(new Animated.Value(ms.travel > 0 ? 0 : 1)).current;

  useEffect(() => {
    if (ms.travel === 0) return;
    const run = Animated.spring(v, {
      toValue: 1,
      delay: arrivalDelay(fromBar, ms),
      useNativeDriver: true,
      ...springOf(ms.bounce),
    });
    run.start();
    return () => run.stop();
  }, [fromBar, ms, v]);

  return (
    <Animated.View
      style={{
        opacity: v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [ms.travel, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

// Created at module level, so a render does not make a new component type.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Reports whether a tab's stack has moved off its first screen. A tab whose
 * stack has not rendered yet has no state and counts as at its first screen.
 */
function deeperThanRoot(route: RouteProp<ParamListBase>): boolean {
  const stack = (route as { state?: { index?: number; routes: unknown[] } }).state;
  if (!stack) return false;
  return (stack.index ?? stack.routes.length - 1) > 0;
}

/**
 * The screen in front of a locked app. Behind the phone's prompt it is the
 * bare ground, since Android dims it and shows through whatever it holds.
 * Once the prompt is dismissed, its button opens it again.
 */
function Locked({ refused, onUnlock }: { refused: boolean; onUnlock: () => void }) {
  const { t } = useT();
  if (!refused) return <Screen>{null}</Screen>;
  return (
    <Screen>
      <View style={styles.centre}>
        <Heading>{t("settings.locked")}</Heading>
        <Body>{t("settings.lockHint")}</Body>
        {/* Not wide: in a column that would stretch it down the whole screen. */}
        <Button label={t("settings.unlock")} labelKey="settings.unlock" tone="accent" wide={false} onPress={onUnlock} />
      </View>
    </Screen>
  );
}

/**
 * Time in the background before the lock closes again. Locking at once would
 * ask for the PIN after every glance at a message.
 */
const AWAY_MS = 60 * 1000;

/**
 * The screen while the engine starts, and the engine's log when it does not
 * answer.
 */
function Waiting({ state, log, onRetry }: { state: string; log: string; onRetry: () => void }) {
  const { p, corners } = useTheme();
  const { t } = useT();
  // This screen is outside the navigator, so it applies the insets itself.
  const inset = useSafeAreaInsets();
  const room = useSideRoom();
  if (state === "starting") {
    return (
      <Screen>
        <View style={[styles.centre, { paddingTop: inset.top }]}>
          <Heading>{t("preview.starting")}</Heading>
          <Body muted>{t("engine.loading")}</Body>
        </View>
      </Screen>
    );
  }
  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.trouble, { paddingTop: inset.top + space.lg, paddingHorizontal: room }]}>
        <Heading>{t("error.unreachable")}</Heading>
        <Text
          style={[
            styles.log,
            { color: p.textSub, backgroundColor: p.surface, ...corners.card },
          ]}
        >
          {log}
        </Text>
        <Button label={t("phone.engineStart")} labelKey="phone.engineStart" tone="accent" onPress={onRetry} />
      </ScrollView>
    </Screen>
  );
}


// No image types are declared for the bundle, so the mark is required.
const MARK = require("./assets/icon.png");

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.xl,
    gap: space.sm,
  },
  trouble: { padding: space.lg, gap: space.md },
  log: { fontFamily: "monospace", fontSize: text.meta, padding: space.md },

  besideBar: { flexDirection: "row" },
  rail: { flex: 1 },
  railInside: { flexGrow: 1 },
  railHead: { alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.xl },
  railHeadNarrow: { alignItems: "center", paddingHorizontal: space.sm, paddingVertical: space.lg },
  railMark: { width: 104, height: 104 },
  railMarkNarrow: { width: 44, height: 44 },
  wordmark: { fontSize: 20, fontWeight: "700", letterSpacing: -0.4 },
  railList: { flex: 1, gap: space.xs, padding: space.md },
  railListNarrow: { padding: space.sm },
  railFoot: { gap: space.xs, padding: space.md },
  // The web's row at a finger's height.
  railRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    minHeight: TOUCH,
    paddingHorizontal: 14,
  },
  railRowNarrow: { justifyContent: "center", paddingHorizontal: 0 },
  railText: { flex: 1, fontSize: 15, fontWeight: "500" },
  // At the row's end, where the web rail puts it, rather than on a glyph's corner.
  railCount: { position: "relative", top: 0, end: 0 },

  // Inset from the edges so the bar floats on the page.
  bar: { padding: 3 },
  well: { flexDirection: "row", gap: 2 },
  // Equal widths whatever the words, and a fixed height so the bar does not
  // change size with the label setting. 48 fits glyph, gap, caption and
  // padding.
  segment: {
    flex: 1,
    minWidth: 0,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  tabText: { fontSize: text.meta, fontWeight: "500" },
  chosenText: { fontWeight: "600" },
  // At the glyph's top corner, over the edge of the segment's content.
  count: {
    position: "absolute",
    top: -4,
    end: -12,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  countText: { fontSize: text.meta, lineHeight: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },

  // Fills the screen so a tap anywhere but a button closes the column, which
  // stands at the bottom over the bar's end.
  ground: { flex: 1, justifyContent: "flex-end", alignItems: "flex-end", gap: 10 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: TOUCH,
    paddingStart: space.lg,
    paddingEnd: 18,
    elevation: 6,
  },
  pillText: { fontSize: text.body },
});
