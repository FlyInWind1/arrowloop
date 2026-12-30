import { INSTANCE_CARD_TEXT, instanceEyebrow, type InstanceCardText } from "@glimstone/core/instanceCard";
import { NavigationContext, NavigationRouteContext } from "@react-navigation/native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useColorScheme,
  useWindowDimensions,
  View,
  type FlatListProps,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type PressableProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from "react-native";
import { FieldGroup } from "./fieldGroup";
import { Glyph, glyphNameForKey, GLYPH, InfoMark, ProviderMark } from "./glyphs";
import { hoverOver } from "../../web/src/lib/oklab";
import {
  contrastOn,
  DEFAULT_ACCENT,
  glyphFor,
  glyphLitFor,
  inkFor,
  layOn,
  mixHex,
  paletteFor,
  RAINBOW,
  resolveAccent,
  cornersFor,
  softOn,
  space,
  text,
  TOUCH,
  type Palette,
  type Corners,
  type Radii,
} from "./theme";
import { DEEP_FIELD, FIELD_FOCUS } from "./stone";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { componentText } from "@glimstone/core/componentTexts";
import { CONFIRM_ARMED_MS, confirmLabel, type ConfirmPhase, type ConfirmVerb, pressConfirm } from "@glimstone/core/confirmButton";
import { splitQuestion } from "@glimstone/core/dialog";
import { useT } from "./i18n";
import { useAppearance, type LabelMode } from "./settings";
import { useSystemAccent } from "./systemAccent";
import { useWalkedPalette } from "./disco";
import { chosenHue } from "./listGroups";
import { animateNext, springOf, useConfirm, useMotion, useSystemReduced, type MotionIntensity } from "./motion";
import { useShake } from "./useShake";
import { arrivalDelay, arrivalSide, edgeReach } from "./motionNative";
import { COLUMN, floatingInset, GUTTER, pageRoom, pageTop, panelWidth, README_GAP, README_W, readmeWidth, titleRow } from "./layout";
import { revealScroll } from "./reveal";
import { useFrame } from "./frame";
import { accentLight, selectionOf, type Selection } from "./selection";
import { BUTTON_FIT, HINT_ROOM } from "./buttonFit";
import { ButtonRow, ButtonRowContext } from "./buttonRow";
import { buttonBox } from "./buttonShape";
import { needOf, Ruler } from "./ruler";
import { armedPaint } from "./confirmArmed";
import { NESTED_EMPTY } from "./emptyState";
import { segmentFace } from "./segmentFace";
import { PICTURE_HEIGHT, SIGN_IN_PICTURE_HEIGHT } from "./pictures/drawing";
import { EmptyPicture, type PictureKind } from "./pictures/EmptyPicture";

// GlimStone's controls for React Native, with the design language's shapes
// and sizes: a notch 22 tall overlapping its card by half, a groove whose
// chosen segment is filled with the accent, a 36 by 20 switch with a 16 knob.
// Surfaces are separated by shade, never by borders, and every radius is read
// from the shape setting at render time.

/** A state button's wash: the share of its hue that tokens.css mixes in. */
const STATE_WASH = 0.17;

/** The light top edge a raised surface takes under GlimStone's light engine, unless the light is off. */
function lightEdge(light: string, scheme: "dark" | "light"): ViewStyle | null {
  if (light === "off") return null;
  return { borderTopWidth: 1, borderTopColor: scheme === "light" ? "rgba(255, 255, 255, 0.9)" : "rgba(255, 255, 255, 0.075)" };
}

export interface Theme {
  p: Palette;
  /** The top edge of a card, from the light setting. */
  edge: ViewStyle | null;
  corners: Record<keyof Radii, Corners>;
  labels: LabelMode;
  rainbow: boolean;
  scheme: "dark" | "light";
  accent: string;
  accentContrast: string;
  /** The accent darkened enough to read as text on this scheme. */
  accentInk: string;
  /** The accent as a glyph on this scheme, clean on light unless it is too pale to see. */
  accentGlyph: string;
  /** The accent as a glyph under a finger or on a tint of its own, dark enough there on light. */
  accentGlyphLit: string;
  /** The colour for one position in a set, or undefined with the mode off. */
  hueAt: (index: number) => string | undefined;
  /** The colour a job or a group chose for itself, which shows with the rainbow off too, or undefined. */
  chosen: (color: string | undefined) => string | undefined;
  /** How a chosen row, tile, segment or bar place is filled, at its rainbow position where it has one. */
  selection: (index?: number) => Selection;
  /**
   * Without cards, where a card draws no surface, no edge and no lift and its
   * notch alone marks the section.
   */
  flat: boolean;
}

/** The ink of the accent fill text stands on, such as a chosen pick row's, which its words take. */
const OnFill = createContext<string | null>(null);

/** Whether this stands on a scrolling page or list, where an empty state is a card among its cards. */
const OnPage = createContext(false);

/** Whether this stands inside a card, whose palette changes without cards. */
const InCard = createContext(false);

export function useTheme(): Theme {
  const system = useColorScheme() === "light" ? "light" : "dark";
  const a = useAppearance();
  const walked = useWalkedPalette();
  const scheme = a.theme === "system" ? system : a.theme;
  // OLED counts whenever dark shows, chosen or from the phone, and waits
  // through light without being switched off.
  // A system accent on a phone without Material You shows the default.
  const accent = resolveAccent(a.accent, useSystemAccent(scheme)) ?? DEFAULT_ACCENT;
  const flat = a.layout === "flat";
  const inCard = useContext(InCard) && flat;
  const base = useMemo(
    () => paletteFor(scheme === "dark" && a.oled ? "oled" : scheme, accent, inCard, a.tone, a.toneStrength),
    [scheme, a.oled, accent, inCard, a.tone, a.toneStrength],
  );
  const hueAt = (index: number) => {
    if (!a.rainbow) return undefined;
    // Disco's colours already carry the rotation.
    if (walked) return walked[((Math.trunc(index) % walked.length) + walked.length) % walked.length];
    const set = a.palette.length ? a.palette : RAINBOW;
    // Zero unless rotation is on, so switching it off restores every colour.
    const off = a.rainbowRotate ? a.rainbowSeed : 0;
    const n = ((Math.trunc(index) % set.length) + set.length) % set.length;
    return set[(n + off) % set.length];
  };
  return {
    scheme,
    p: base,
    edge: lightEdge(a.light, scheme),
    corners: cornersFor(a.shape),
    // A stored `reactive` resolves to symbols; see settings.ts.
    labels: a.labels === "reactive" ? "glyph" : a.labels,
    rainbow: a.rainbow,
    accent,
    accentContrast: contrastOn(accent),
    accentInk: inkFor(accent, scheme),
    accentGlyph: glyphFor(accent, scheme),
    accentGlyphLit: glyphLitFor(accent, scheme),
    hueAt,
    chosen: (color: string | undefined) => chosenHue(color, a.palette.length ? a.palette : RAINBOW),
    selection: (index?: number) => selectionOf((index === undefined ? undefined : hueAt(index)) ?? accent, a.light, base.text),
    flat,
  };
}

export function usePalette(): Palette {
  return useTheme().p;
}

/** Returns the colour for a position in a set, or the accent without the rainbow. */
export function useHue(index: number): string {
  const { accent, hueAt } = useTheme();
  return hueAt(index) ?? accent;
}

/**
 * The cards of one page or list arriving: each takes the next place in line,
 * and the whole line plays again when the tab comes back into view. A card
 * that mounts after the list was scrolled came in by scrolling, and appears
 * without flying in.
 */
type Line = { take: () => number; round: number; scrolled: { current: boolean } };
const Arrival = createContext<Line | null>(null);

/** The moving style for one card on a page, or nothing outside a page. */
function useArrival() {
  const line = useContext(Arrival);
  const { ms } = useMotion();
  const place = useRef<number | null>(null);
  const late = useRef(false);
  if (line && place.current === null) {
    place.current = line.take();
    late.current = line.scrolled.current;
  }
  const v = useRef(new Animated.Value(line && ms.travel > 0 && !late.current ? 0 : 1)).current;
  const round = line?.round;
  const born = useRef(round);

  useEffect(() => {
    if (round === undefined || ms.travel === 0 || (late.current && round === born.current)) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    // Waiting for the tab's first focus, which follows the mount at once.
    if (round < 0) return;
    const run = Animated.spring(v, {
      toValue: 1,
      delay: arrivalDelay(place.current ?? 0, ms),
      useNativeDriver: true,
      ...springOf(ms.bounce),
    });
    run.start();
    return () => run.stop();
  }, [round, ms, v]);

  if (!line) return null;
  // Every other card comes from the other side. Translation only: a card
  // holds a meter and buttons that move on their own.
  const side = arrivalSide(place.current ?? 0);
  return {
    opacity: v.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }),
    transform: [
      { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [ms.travel, 0] }) },
      { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [side * ms.sway, 0] }) },
    ],
  };
}

/**
 * How far a control dims while a finger holds it. A touch screen has no hover,
 * so this is how a press is answered at every motion level.
 */
export const HELD = 0.6;

/** How far a control that cannot be used is dimmed. */
const SHUT = 0.45;

/**
 * A scale that gives way under a finger and springs back, and an opacity that
 * dims while the finger stays. The dim is set rather than animated, since
 * opacity never rides a spring.
 *
 * `off` belongs in the same value: Android keeps the last opacity the native
 * driver wrote and ignores a plain number that follows it.
 */
export function usePress(off = false) {
  const { ms } = useMotion();
  const scale = useRef(new Animated.Value(1)).current;
  const held = useRef(new Animated.Value(1)).current;
  const dim = useMemo(() => Animated.multiply(held, off ? SHUT : 1), [held, off]);
  const to = (value: number) =>
    Animated.spring(scale, { toValue: value, useNativeDriver: true, ...springOf(ms.bounce) }).start();
  return {
    scale,
    dim,
    onPressIn: () => {
      held.setValue(HELD);
      if (ms.press < 1) to(ms.press);
    },
    onPressOut: () => {
      held.setValue(1);
      to(1);
    },
  };
}

/**
 * A Pressable that dims while it is held. With no `onLongPress` anywhere, a
 * long press still ends in `onPress`: it counts as a slow tap.
 */
export function Press({ style, ...props }: Omit<PressableProps, "style"> & { style?: StyleProp<ViewStyle> }) {
  return <Pressable {...props} style={({ pressed }) => [style, pressed && !props.disabled ? styles.held : null]} />;
}

/**
 * A Press that can be `grey`. Then it does nothing, shakes when it is pressed
 * and tells a screen reader that it is unavailable.
 */
export function GreyPress({
  grey = false,
  style,
  onPress,
  android_ripple,
  accessibilityState,
  ...props
}: Omit<PressableProps, "style" | "disabled"> & { grey?: boolean; style?: StyleProp<ViewStyle> }) {
  const shaking = useShake();
  const [held, setHeld] = useState(false);
  return (
    <AnimatedPressable
      {...props}
      onPress={grey ? shaking.shake : onPress}
      onPressIn={() => setHeld(true)}
      onPressOut={() => setHeld(false)}
      android_ripple={grey ? undefined : android_ripple}
      accessibilityState={{ ...accessibilityState, disabled: grey }}
      style={[style, held && !grey ? styles.held : null, { transform: [{ translateX: shaking.shift }] }]}
    />
  );
}

/**
 * What a scrolling page or list shares: the arrival line for its cards and a
 * spring at either end, where the content runs on past the edge and swings
 * back. Android's own overscroll glow stays at the levels without one.
 */
function useScrollMotion() {
  const { ms } = useMotion();
  const nav = useContext(NavigationContext);
  // Outside a navigator nothing will report focus, so the cards go at once;
  // a page that mounts after its tab was focused goes at once as well.
  const [round, setRound] = useState(!nav || nav.isFocused() ? 0 : -1);
  const next = useRef(0);
  const scrolled = useRef(false);
  // A tab stays mounted when it is left, so its cards arrive again on return.
  useEffect(() => nav?.addListener("focus", () => setRound((r) => r + 1)), [nav]);
  const line = useMemo<Line>(() => ({ take: () => next.current++, round, scrolled }), [round]);

  const shift = useRef(new Animated.Value(0)).current;
  const resting = useRef<"top" | "bottom" | null>("top");
  const kick = (edge: "top" | "bottom", speed: number) => {
    Animated.sequence([
      Animated.timing(shift, { toValue: edgeReach(edge, speed, ms), duration: 90, useNativeDriver: true }),
      Animated.spring(shift, { toValue: 0, useNativeDriver: true, ...springOf(ms.bounce) }),
    ]).start();
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement, velocity } = e.nativeEvent;
    if (contentOffset.y > 0) scrolled.current = true;
    const at =
      contentOffset.y <= 0
        ? "top"
        : contentOffset.y + layoutMeasurement.height >= contentSize.height - 1
          ? "bottom"
          : null;
    if (at && at !== resting.current && ms.edge > 0) kick(at, velocity?.y ?? 0);
    resting.current = at;
  };

  return {
    line,
    style: { flex: 1, transform: [{ translateY: shift }] },
    scroll: {
      onScroll,
      scrollEventThrottle: 16,
      overScrollMode: ms.edge > 0 ? ("never" as const) : ("auto" as const),
    },
  };
}

/**
 * The padding beside a page's column, its gutter on a phone and more on a
 * screen wide enough to stretch the cards. Beside the side bar a list asks to
 * `spread` across the page.
 */
export function useSideRoom(gutter: number = space.lg, spread = false): number {
  return pageRoom(useFrame(), gutter, spread);
}

/**
 * A FlatList whose cards arrive like a page's and which springs at either
 * end. Its rows keep to the page's column, whatever side padding the list asks for.
 */
export function MovingList<T>(props: FlatListProps<T>) {
  const motion = useScrollMotion();
  const room = useSideRoom(space.lg, true);
  const { onScroll } = props;
  return (
    <OnPage.Provider value>
      <Arrival.Provider value={motion.line}>
        <Animated.View style={motion.style}>
          <FlatList
            keyboardShouldPersistTaps="handled"
            {...props}
            {...motion.scroll}
            contentContainerStyle={[props.contentContainerStyle, { paddingHorizontal: room }]}
            onScroll={(e) => {
              motion.scroll.onScroll(e);
              onScroll?.(e);
            }}
          />
        </Animated.View>
      </Arrival.Provider>
    </OnPage.Provider>
  );
}

/** A row that is not a card, arriving with the cards around it. */
export function Arrive({ children }: { children: ReactNode }) {
  const arrival = useArrival();
  return <Animated.View style={arrival}>{children}</Animated.View>;
}

export function Screen({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  return <View style={[styles.screen, { backgroundColor: p.background }]}>{children}</View>;
}

/**
 * A plain surface one shade above the page, without border or title, and
 * without cards no surface at all, only its room. It keeps a titled card's
 * room above it, so stacked cards of either kind stand 32 apart, unless it is
 * one `row` of a list, which keeps the list's own gap.
 */
export function Card({
  children,
  onPress,
  onLongPress,
  onRelease,
  style,
  hue,
  row = false,
  ...a11y
}: {
  children: ReactNode;
  row?: boolean;
  onPress?: () => void;
  /** A long press, which lifts a card that can be moved, never a menu. */
  onLongPress?: (e: GestureResponderEvent) => void;
  /** The finger leaving the card, whatever the press turned out to be. */
  onRelease?: () => void;
  style?: StyleProp<ViewStyle>;
  hue?: string;
} & Pick<PressableProps, "accessibilityHint" | "accessibilityActions" | "onAccessibilityAction">) {
  const { p, corners, edge, flat } = useTheme();
  const arrival = useArrival();
  const press = usePress();
  const body = (
    <View style={[styles.card, corners.card, flat ? null : [{ backgroundColor: p.surface }, edge], style]}>
      <InCard.Provider value>
        <FieldGroup>{children}</FieldGroup>
      </InCard.Provider>
    </View>
  );
  const room = row ? null : styles.cardRoom;
  if (!onPress) return <Animated.View style={[room, arrival]}>{body}</Animated.View>;
  return (
    <Animated.View
      style={[
        room,
        arrival,
        {
          opacity: arrival ? Animated.multiply(arrival.opacity, press.dim) : press.dim,
          transform: [...(arrival?.transform ?? []), { scale: press.scale }],
        },
      ]}
    >
      <Pressable
        {...a11y}
        onPress={onPress}
        onPressIn={press.onPressIn}
        onPressOut={() => {
          press.onPressOut();
          onRelease?.();
        }}
        // A lifted card is carried, not pressed, so it stops looking held.
        onLongPress={
          onLongPress &&
          ((e) => {
            press.onPressOut();
            onLongPress(e);
          })
        }
        android_ripple={{ color: p.hover }}
        style={corners.card}
      >
        {body}
      </Pressable>
    </Animated.View>
  );
}

/**
 * Whether a control stands in a filled sub-card or row, whose surface2 a quiet
 * button and a track would vanish into, so they step up to surface3.
 */
export const OnWell = createContext(false);
/** Whether a group stands in a window, which is one card already. */
const InSheet = createContext(false);
/**
 * A text field's ground. In a filled sub-card it takes the deeper wash on the
 * well, since its usual ground is the well's own surface2. With the keyboard
 * it shows that in its fill alone, without a line around it.
 */
export function useFieldFill(focused: boolean): string {
  const { p, scheme, accent, flat } = useTheme();
  const well = useContext(OnWell);
  if (!focused) return well ? layOn(p.surface2, DEEP_FIELD[scheme]) : p.field;
  const ground = well ? p.surface2 : flat ? p.background : p.surface;
  return scheme === "light" ? mixHex(ground, accent, FIELD_FOCUS.light) : layOn(ground, FIELD_FOCUS.dark);
}

/**
 * A card whose title is a notch: a filled badge sitting half over the top
 * edge, with the card's (i) beside the title. Without cards the notch alone
 * marks the section on the ground.
 */
export function Section({
  title,
  hint,
  hue,
  step,
  onTitlePress,
  action,
  children,
}: {
  title: string;
  hint?: string;
  /** This card's position among the page's cards, 0-based. */
  hue?: number;
  /** A numbered step's number, drawn as a badge of its own before the title. */
  step?: number;
  /** A tap on the title, which looks the same whether or not this is set. */
  onTitlePress?: () => void;
  /** One thing for the whole card, such as its state, at the end of the top edge level with the notch. */
  action?: ReactNode;
  children: ReactNode;
}) {
  const { p, corners, accent, accentContrast, hueAt, edge, flat } = useTheme();
  const fill = (hue !== undefined ? hueAt(hue) : undefined) ?? accent;
  const ink = contrastOn(fill) || accentContrast;
  const arrival = useArrival();
  return (
    <Animated.View style={[styles.notchWrap, arrival]}>
      <View style={[styles.notchCard, corners.card, flat ? null : [{ backgroundColor: p.surface }, edge]]}>
        <InCard.Provider value>
          <FieldGroup>{children}</FieldGroup>
        </InCard.Provider>
      </View>
      {step !== undefined ? (
        <View style={[styles.notch, { backgroundColor: fill, ...corners.pill }]}>
          <Text style={[styles.notchText, styles.notchNumber, { color: ink }]}>{step}</Text>
        </View>
      ) : null}
      <View style={[styles.notch, step !== undefined ? styles.notchAfterStep : null, { backgroundColor: fill, ...corners.pill }]}>
        <Text
          style={[styles.notchText, { color: ink }]}
          numberOfLines={1}
          onPress={onTitlePress}
          // No pressed state, so a listening title does not give itself away.
          disabled={!onTitlePress}
        >
          {title}
        </Text>
        {hint ? <InfoBubble tip={hint} on={ink} /> : null}
      </View>
      {action ? <View style={[styles.notchAction, corners.pill, flat ? null : [styles.notchLift, { backgroundColor: p.surface }]]}>{action}</View> : null}
    </Animated.View>
  );
}

/**
 * The top of a card that a virtualised list draws piece by piece: the notch
 * and the card's upper corners. The rows go in ListPiece and the card closes
 * with ListEnd, so a long list still reads as one card.
 */
export function ListTop({ title, hue }: { title: string; hue?: number }) {
  const { p, corners, accent, hueAt, flat } = useTheme();
  const fill = (hue !== undefined ? hueAt(hue) : undefined) ?? accent;
  const c = corners.card;
  return (
    <View style={styles.notchWrap}>
      <View
        style={[
          styles.listTop,
          {
            backgroundColor: flat ? "transparent" : p.surface,
            borderTopLeftRadius: c.borderTopLeftRadius ?? c.borderRadius,
            borderTopRightRadius: c.borderTopRightRadius ?? c.borderRadius,
          },
        ]}
      />
      <View style={[styles.notch, { backgroundColor: fill, ...corners.pill }]}>
        <Text style={[styles.notchText, { color: contrastOn(fill) }]} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </View>
  );
}

/** The upper end of such a card where it needs no title. */
export function ListStart() {
  const { p, corners, flat } = useTheme();
  const c = corners.card;
  return (
    <View
      style={[
        styles.listEnd,
        {
          backgroundColor: flat ? "transparent" : p.surface,
          borderTopLeftRadius: c.borderTopLeftRadius ?? c.borderRadius,
          borderTopRightRadius: c.borderTopRightRadius ?? c.borderRadius,
        },
      ]}
    />
  );
}

/** One stretch of a ListTop's card, at the card's ground and side padding. */
export function ListPiece({ children }: { children: ReactNode }) {
  const { p, flat } = useTheme();
  return (
    <View style={[styles.listPiece, { backgroundColor: flat ? "transparent" : p.surface }]}>
      <InCard.Provider value>{children}</InCard.Provider>
    </View>
  );
}

/** The lower end of a ListTop's card. */
export function ListEnd() {
  const { p, corners, flat } = useTheme();
  const c = corners.card;
  return (
    <View
      style={[
        styles.listEnd,
        {
          backgroundColor: flat ? "transparent" : p.surface,
          borderBottomLeftRadius: c.borderBottomLeftRadius ?? c.borderRadius,
          borderBottomRightRadius: c.borderBottomRightRadius ?? c.borderRadius,
        },
      ]}
    />
  );
}

/**
 * A window that rises from the bottom edge, for what a row used to fold out:
 * its title as a badge, the content scrolling between, and Close in the
 * bottom row, in reach of the thumb. Beside the side bar it stands as the
 * web's panel along the end edge, or `centred` as the web's dialog where the
 * web opens one. A window that saves something brings its own buttons for
 * the bottom row.
 */
export function Sheet({
  open,
  title,
  hint,
  onClose,
  centred,
  foot,
  children,
}: {
  open: boolean;
  title: string;
  hint?: string;
  onClose: () => void;
  centred?: boolean;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const { p, corners, accent } = useTheme();
  const { t } = useT();
  const { ms } = useMotion();
  const inset = useSafeAreaInsets();
  const { wide } = useFrame();
  // As wide as the bar, which stops where the page's column does.
  const room = useSideRoom(space.md);
  const { width } = useWindowDimensions();
  // A field inside, such as a backup's password, stays above the keyboard.
  const keyboard = useKeyboardOverlap();
  const ground = !wide
    ? [styles.sheetGround, { paddingHorizontal: room, paddingBottom: Math.max(inset.bottom, space.sm) + keyboard.covered }]
    : [
        centred ? styles.dialogGround : styles.panelGround,
        {
          paddingTop: inset.top + GUTTER,
          paddingBottom: inset.bottom + GUTTER + keyboard.covered,
          paddingLeft: inset.left + GUTTER,
          paddingRight: inset.right + GUTTER,
        },
      ];
  const shape = !wide ? styles.sheet : centred ? styles.dialog : [styles.panel, { width: panelWidth(width) }];
  return (
    <Modal visible={open} transparent animationType={ms.fade ? "fade" : "none"} onRequestClose={onClose}>
      <View ref={keyboard.ground} style={ground}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: p.scrim }]} onPress={onClose} />
        <View style={[shape, { backgroundColor: p.surface, ...corners.card }]}>
          <View style={styles.sheetHead}>
            <View style={[styles.sheetTitle, { backgroundColor: accent, ...corners.pill }]}>
              <Text style={[styles.notchText, { color: contrastOn(accent) }]} numberOfLines={2}>
                {title}
              </Text>
              {hint ? <InfoBubble tip={hint} on={contrastOn(accent)} /> : null}
            </View>
          </View>
          <ScrollView
            style={wide && !centred ? styles.panelScroll : styles.sheetScroll}
            contentContainerStyle={styles.sheetBody}
            keyboardShouldPersistTaps="handled"
          >
            <InSheet.Provider value>{children}</InSheet.Provider>
          </ScrollView>
          <View style={styles.sheetFoot}>
            <ButtonRow foot>{foot ?? <Button label={t("common.close")} labelKey="common.close" onPress={onClose} />}</ButtonRow>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** A row inside a card: label left, control flush right. */
export function Row({
  label,
  hint,
  control,
  onPress,
}: {
  label: string;
  hint?: string;
  control?: ReactNode;
  onPress?: () => void;
}) {
  const { p } = useTheme();
  const body = (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={[styles.body, { color: p.text, flexShrink: 1 }]}>{label}</Text>
        {hint ? <InfoBubble tip={hint} /> : null}
      </View>
      {control}
    </View>
  );
  return onPress ? (
    <Press onPress={onPress} accessibilityRole="button">
      {body}
    </Press>
  ) : (
    body
  );
}

export function Heading({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  return <Text style={[styles.heading, { color: p.text }]}>{children}</Text>;
}

export function Title({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  return <Text style={[styles.title, { color: p.text }]}>{children}</Text>;
}

/**
 * The head of a job or target card: the provider's logo, the name at heading
 * size, then whatever else belongs on the line.
 */
export function CardHead({
  mark,
  title,
  wrap = false,
  children,
}: {
  /** The provider's logo, where the target names one. */
  mark?: string;
  title: string;
  /** Puts what follows the name on a line of its own when both do not fit. */
  wrap?: boolean;
  /** Badges, a menu, anything that belongs on the same line. */
  children?: ReactNode;
}) {
  const { p, scheme } = useTheme();
  return (
    <View style={[styles.cardHead, wrap ? styles.cardHeadWrap : null]}>
      {mark ? (
        <View style={styles.cardHeadMark}>
          <ProviderMark name={mark} width={32} height={32} color={p.textSub} scheme={scheme} />
        </View>
      ) : null}
      <Text style={[styles.cardHeadTitle, wrap ? styles.cardHeadNamed : null, { color: p.text }]} numberOfLines={1}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function Body({
  children,
  muted,
  lines,
  onTextLayout,
}: {
  children: ReactNode;
  muted?: boolean;
  /** The most lines shown, the rest cut with an ellipsis. */
  lines?: number;
  onTextLayout?: TextProps["onTextLayout"];
}) {
  const { p } = useTheme();
  const fill = useContext(OnFill);
  return (
    <Text
      style={[styles.body, { color: fill ?? (muted ? p.textMuted : p.textSub) }]}
      numberOfLines={lines}
      onTextLayout={onTextLayout}
    >
      {children}
    </Text>
  );
}

export function Caption({ children }: { children: ReactNode }) {
  const { p } = useTheme();
  return <Text style={[styles.caption, { color: useContext(OnFill) ?? p.textMuted }]}>{children}</Text>;
}

/**
 * A label and a value on one line, for reading rather than changing, unlike
 * Row. The value is the brighter ink and wraps instead of squeezing the label.
 */
export function Pair({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  const { p } = useTheme();
  const named = <Text style={[styles.pairLabel, { color: p.textMuted }]}>{label}</Text>;
  return (
    <View style={styles.pair}>
      {hint ? (
        <View style={styles.axisRow}>
          {named}
          <InfoBubble tip={hint} />
        </View>
      ) : (
        named
      )}
      <Text style={[styles.pairValue, { color: p.text }]}>{value}</Text>
    </View>
  );
}

/**
 * A small label naming an axis above its control, in sentence case and the
 * muted colour, since spaced capitals read slower than words.
 */
export function AxisLabel({ children, hint }: { children: ReactNode; hint?: string }) {
  const { p } = useTheme();
  if (!hint) return <Text style={[styles.axis, { color: p.textMuted }]}>{children}</Text>;
  return (
    <View style={styles.axisRow}>
      <Text style={[styles.axis, { color: p.textMuted }]}>{children}</Text>
      <InfoBubble tip={hint} />
    </View>
  );
}

/** The name of a settings row whose control stands under it, at the size of every other row's name. */
export function RowLabel({ children, hint }: { children: ReactNode; hint?: string }) {
  const { p } = useTheme();
  return (
    <View style={styles.axisRow}>
      <Text style={[styles.rowLabel, { color: p.text }]}>{children}</Text>
      {hint ? <InfoBubble tip={hint} /> : null}
    </View>
  );
}

/** The nested corner, the card's less the 6 between them, so the two run alongside. */
export function nested(c: Corners): Corners {
  const less = (r: number | undefined) => (r === undefined ? undefined : Math.max(0, r - 6));
  return {
    borderRadius: less(c.borderRadius)!,
    borderTopLeftRadius: less(c.borderTopLeftRadius),
    borderTopRightRadius: less(c.borderTopRightRadius),
    borderBottomLeftRadius: less(c.borderBottomLeftRadius),
    borderBottomRightRadius: less(c.borderBottomRightRadius),
  };
}

/**
 * GlimStone's sub-card, for each of several things a card lists. With cards it
 * is a filled group in surface2, without them it lies on its card, and in a
 * window it always lies flat. Its title is a plain line either way, so the
 * group reads as part of its card. With `onPress` the whole group opens its
 * object.
 */
export function SubCard({
  title,
  hint,
  onPress,
  children,
}: {
  /** Left out, the group is a plain box, for one that names itself inside. */
  title?: string;
  hint?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const { p, corners } = theme;
  const inSheet = useContext(InSheet);
  const bare = theme.flat || inSheet;
  const body = (
    <OnWell.Provider value={!bare}>
      {title ? (
        <View style={styles.subHead}>
          <Text style={[styles.subTitle, { color: p.text }]} accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
          {hint ? <InfoBubble tip={hint} /> : null}
        </View>
      ) : null}
      {children}
    </OnWell.Provider>
  );
  const style = bare ? [styles.sub, inSheet && title ? styles.subInSheet : null] : [styles.sub, styles.subFilled, { backgroundColor: p.surface2, ...nested(corners.card) }];
  if (!onPress) return <View style={style}>{body}</View>;
  return (
    <Press onPress={onPress} accessibilityRole="button" android_ripple={{ color: p.hover }} style={style}>
      {body}
    </Press>
  );
}

/**
 * GlimStone's instance card, drawn here since its React package does not run
 * on the phone. It lies as a group on the card that lists the instances, and
 * its `hue` colours the strip behind the logo.
 */
export function InstanceCard({
  logo: Logo,
  name,
  eyebrow,
  system,
  badges,
  facts,
  figures,
  note,
  onOpen,
  text = INSTANCE_CARD_TEXT,
  hue,
  children,
  actions,
}: {
  /** The app's logo in the one colour that reads on the strip, on every card of the app. */
  logo?: ComponentType<{ color: string }>;
  name: string;
  /** The kind of instance, such as "Container". */
  eyebrow?: string;
  /** The system it runs on, after the kind. */
  system?: string;
  badges?: ReactNode;
  /** Joined with a dot, the empty ones left out. */
  facts?: (string | undefined)[];
  figures?: { value: string; label: string }[];
  /** The one line that matters most, at the start of the foot. */
  note?: string;
  /** Shows Open at the end of the foot, which leads to the instance's details. */
  onOpen?: () => void;
  /** The word on Open, from componentText(lang).instanceCard. */
  text?: InstanceCardText;
  /** This card's position among the page's cards, 0-based. */
  hue?: number;
  children?: ReactNode;
  /** Buttons of the card's own, where it has no Open. */
  actions?: ReactNode;
}) {
  const { p, corners, accent, hueAt, flat } = useTheme();
  const fill = (hue !== undefined ? hueAt(hue) : undefined) ?? accent;
  const shown = facts?.filter(Boolean) ?? [];
  const brow = instanceEyebrow(eyebrow, system);
  const acts =
    note || actions || onOpen ? (
      <View style={styles.instanceActs}>
        {note ? <View style={styles.instanceNote}><Caption>{note}</Caption></View> : null}
        {actions}
        {onOpen ? <Button label={text.open} labelKey="open" onPress={onOpen} /> : null}
      </View>
    ) : null;
  return (
    <View style={[styles.instance, nested(corners.card), flat ? null : { backgroundColor: p.surface2 }]}>
      <OnWell.Provider value={!flat}>
        {Logo ? (
          <View style={[styles.instanceStrip, { backgroundColor: fill }]}>
            <Logo color={contrastOn(fill)} />
          </View>
        ) : null}
        <View style={styles.instanceBody}>
          <View style={styles.instanceMain}>
            <View style={styles.instanceName}>
              <Text style={[styles.title, styles.instanceTitle, { color: p.text }]} accessibilityRole="header">
                {name}
              </Text>
              {badges ? <View style={styles.instanceBadges}>{badges}</View> : null}
            </View>
            {brow ? <Text style={[styles.eyebrow, { color: p.textMuted }]}>{brow}</Text> : null}
            {shown.length > 0 ? <Text style={[styles.caption, { color: p.textMuted }]}>{shown.join(" · ")}</Text> : null}
            {figures && figures.length > 0 ? (
              <View style={styles.instanceFigures}>
                {figures.map((figure) => (
                  <View key={figure.label}>
                    <Text style={[styles.figureValue, { color: p.text }]}>{figure.value}</Text>
                    <Text style={[styles.axis, { color: p.textMuted }]}>{figure.label}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
          {children}
          {acts}
        </View>
      </OnWell.Provider>
    </View>
  );
}

export function Mono({ children, lines }: { children: ReactNode; lines?: number }) {
  const { p } = useTheme();
  return (
    <Text style={[styles.mono, { color: useContext(OnFill) ?? p.textSub }]} numberOfLines={lines} ellipsizeMode="middle">
      {children}
    </Text>
  );
}

export type Tone = "accent" | "neutral" | "ok" | "fail" | "warn";

/**
 * A status word on a faint wash of its colour; a fully filled fail badge
 * would read as an alarm.
 */
export function Badge({
  label,
  tone = "neutral",
  inRow = false,
}: {
  label: string;
  tone?: Tone;
  /**
   * In a connection row, a size below its buttons so it reads as a state, and
   * washed over the card's surface, since the row's darker ground would take
   * its text under 4.5:1.
   */
  inRow?: boolean;
}) {
  const { p, corners, accentInk } = useTheme();
  const ink = {
    accent: accentInk,
    neutral: p.neutralInk,
    ok: p.okInk,
    fail: p.failInk,
    warn: p.warnInk,
  }[tone];
  const badge = (
    <View style={[styles.badge, inRow ? styles.badgeInRow : null, { backgroundColor: softOn(ink, 0.15), ...corners.pill }]}>
      <Text style={[styles.badgeText, { color: ink }]}>{label}</Text>
    </View>
  );
  return (
    <View style={styles.badgePlace}>
      {inRow ? <View style={[styles.badgeGround, { backgroundColor: p.surface, ...corners.pill }]}>{badge}</View> : badge}
    </View>
  );
}

/**
 * GlimStone's slosh dials for a bar's end, per motion level: one swing to each
 * wall and back in ms, how far the end surges out and how far it leans.
 */
const SLOSH: Record<MotionIntensity, { dur: number; surge: number; lean: number } | null> = {
  storm: { dur: 2600, surge: 7, lean: 18 },
  wild: { dur: 3600, surge: 5, lean: 12 },
  subtle: { dur: 5000, surge: 3.5, lean: 8 },
  off: null,
};

/**
 * The end of a fill level, which surges out leaning forward and draws back.
 * It never runs under Android's reduce motion, not even in the storm, since it
 * never ends.
 */
function SloshEnd({ color }: { color: string }) {
  const { intensity } = useMotion();
  const reduced = useSystemReduced();
  const dials = reduced ? null : SLOSH[intensity];
  const phase = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!dials) return;
    phase.setValue(0);
    const loop = Animated.loop(
      Animated.timing(phase, { toValue: 1, duration: dials.dur, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [dials, phase]);

  if (!dials) return null;
  const width = dials.surge + 2;
  const at = (share: number) => -width + dials.surge * share;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.sloshEnd,
        {
          width,
          backgroundColor: color,
          transform: [
            {
              translateX: phase.interpolate({
                inputRange: [0, 0.25, 0.5, 0.75, 1],
                outputRange: [at(0.4), at(0.15), at(0.4), at(1), at(0.4)],
              }),
            },
            {
              skewX: phase.interpolate({
                inputRange: [0, 0.25, 0.5, 0.75, 1],
                outputRange: ["0deg", `${dials.lean * 0.5}deg`, "0deg", `${-dials.lean}deg`, "0deg"],
              }),
            },
          ],
        },
      ]}
    />
  );
}

/**
 * A filled track for progress and for how full a target is. A total of zero
 * draws an empty track rather than a NaN width, which would render full. A
 * fill level sloshes at its end; a transfer's progress does not.
 */
export function Meter({ done, total, hue, slosh = false }: { done: number; total: number; hue?: string; slosh?: boolean }) {
  const { p, corners, accent } = useTheme();
  const { intensity, ms } = useMotion();
  const track = useContext(OnWell) ? p.surface3 : p.surface2;
  const fill = hue ?? accent;
  const part = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;

  // A driven value rather than a layout animation, since only the fill's width
  // changes. Width cannot use the native driver, which is affordable because
  // the callers throttle their updates.
  const width = useRef(new Animated.Value(part)).current;
  useEffect(() => {
    if (!ms.layout) {
      width.setValue(part);
      return;
    }
    // Critical damping for this spring is near 20, so both spring levels
    // overshoot visibly.
    const run = ms.spring
      ? Animated.spring(width, {
          toValue: part,
          useNativeDriver: false,
          damping: 22 * ms.damping,
          stiffness: 140,
          mass: 0.7,
        })
      : Animated.timing(width, { toValue: part, useNativeDriver: false, duration: ms.layout });
    run.start();
    return () => run.stop();
  }, [part, ms.layout, ms.spring, width, intensity]);

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: Math.max(total, 0), now: Math.max(0, Math.min(done, total)) }}
      style={[styles.meter, { backgroundColor: track, ...corners.pill }]}
    >
      <Animated.View
        style={[
          styles.meterFill,
          {
            backgroundColor: fill,
            ...corners.pill,
            // Clamped again, since the spring overshoots past the track's end.
            width: width.interpolate({
              inputRange: [0, 1],
              outputRange: ["0%", "100%"],
              extrapolate: "clamp",
            }),
          },
        ]}
      >
        {slosh && part > 0 ? <SloshEnd color={fill} /> : null}
      </Animated.View>
    </View>
  );
}

/**
 * An (i) that opens its explanation in a small dialog on tap, since a phone
 * has no hover and a tooltip inside a narrow tile would wrap badly. `on` is the
 * ink of a filled surface underneath, such as a notch in the accent.
 */
export function InfoBubble({ tip, on }: { tip: string; on?: string }) {
  const { p } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Press
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={tip}
        // Often sits on a pressable tile.
        hitSlop={8}
        style={[styles.bubble, on ? null : styles.bubbleIdle]}
      >
        <InfoMark color={on ?? p.textMuted} />
      </Press>
      <Tip open={open} text={tip} onClose={() => setOpen(false)} />
    </>
  );
}

/** A short text in a small card over the page, which a tap anywhere closes. */
export function Tip({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const { p, corners } = useTheme();
  const { ms } = useMotion();
  return (
    // The platform fade follows Android's animator scale; the motion setting
    // decides whether it runs at all.
    <Modal visible={open} transparent animationType={ms.fade ? "fade" : "none"} onRequestClose={onClose}>
      <Pressable style={[styles.tipGround, { backgroundColor: p.scrim }]} onPress={onClose}>
        <View style={[styles.tipCard, { backgroundColor: p.surface2, ...corners.card }]}>
          <Text style={[styles.tipText, { color: p.text }]}>{text}</Text>
        </View>
      </Pressable>
    </Modal>
  );
}

/**
 * A glyph in the tile of a glyph-only button, for a sign that stands among
 * such buttons and does nothing when touched, so a column of them reads as
 * one. Screen readers hear it as text, not as a button.
 */
export function GlyphTile({ glyph, color, spoken }: { glyph: string; color: string; spoken: string }) {
  const { p, corners } = useTheme();
  const raised = useContext(OnWell);
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={[styles.button, { backgroundColor: raised ? p.surface3 : p.surface2, ...corners.pill, ...buttonBox({ glyphAlone: true }) }]}
    >
      <Glyph name={glyph} color={color} />
    </View>
  );
}

/** A button under a question can neither be pressed nor read out. */
const OUT_OF_REACH = { pointerEvents: "none", importantForAccessibility: "no-hide-descendants" } as const;

/**
 * A labelled button that follows the label setting. Its glyph comes from the
 * translation key through the web app's rule table; a button without a glyph
 * shows its word in every mode.
 *
 * `tone`: `accent` fills with the hue; `neutral` keeps the neutral surface and
 * text ink, since a coloured word on grey reads as a link; `danger` uses the
 * fail colour as ink; `ok` and `fail` fill with the status colour to show a
 * result. `danger`, `ok` and `fail` ignore `hue`.
 *
 * `shake` is a counter: every increment runs one shake. A greyed button also
 * shakes when it is pressed.
 */
export function Button({
  label,
  labelKey,
  mark,
  onPress,
  tone = "neutral",
  hue,
  busy,
  disabled,
  wide,
  snug,
  small,
  shake,
  confirm,
  glyph: named,
  glyphOnly,
  hint,
  spoken,
  inWell = false,
  selected,
  paint,
  under,
  asking = false,
}: {
  label: string;
  /** The translation key behind `label`, which picks the glyph. */
  labelKey?: string;
  /** A glyph name overriding the one `labelKey` would pick. */
  glyph?: string;
  /** The glyph without its word whatever the label setting, where a row has no room for words. */
  glyphOnly?: boolean;
  /**
   * An explicit mark, such as a brand logo, drawn from the ink this button
   * computes. `held` says that a finger is on it and its ground is lit.
   */
  mark?: (ink: string, held: boolean) => ReactNode;
  onPress: () => void;
  tone?: "accent" | "neutral" | "danger" | "ok" | "fail";
  /** This button's position among its siblings, for the rainbow. */
  hue?: number;
  busy?: boolean;
  disabled?: boolean;
  /** Grows along its row, where the answers share the line evenly. */
  wide?: boolean;
  /** Half the side padding, for a row that shares a narrow screen between several buttons. */
  snug?: boolean;
  /** Flatter, for a button beside a field inside a card. A finger still has the full height. */
  small?: boolean;
  /** Increment to shake once. */
  shake?: number;
  /** Increment to swell once, when what the button did has landed. */
  confirm?: number;
  /** The "(i)" at the end of the button, for what the name cannot say. */
  hint?: string;
  /** What a screen reader says in place of the label, where the label is too short. */
  spoken?: string;
  /** Stands in a well such as a connection row, whose surface a quiet button would vanish into. */
  inWell?: boolean;
  /** One of several answers, and whether it is the one in force. */
  selected?: boolean;
  /** A ground and an ink in place of the tone's, as an armed ConfirmButton takes. */
  paint?: { ground: string; ink: string };
  /** Drawn across the button under its glyph and words, clipped to its shape. */
  under?: ReactNode;
  /** Its label is the question of an armed ConfirmButton, said in words in every label mode. */
  asking?: boolean;
}) {
  const { p, corners, labels, accent, hueAt, scheme } = useTheme();
  const { ms } = useMotion();
  const raised = useContext(OnWell) || inWell;
  const { light } = useAppearance();
  const fill = (hue !== undefined ? hueAt(hue) : undefined) ?? accent;
  // GlimStone's rule 40: a grey button takes the accent's hover while it is
  // held, the colour a row takes, and all of the accent in its glyph, and its
  // words keep their colour. A finger is the only thing that reaches for a
  // button here.
  const [held, setHeld] = useState(false);
  const tint = glyphLitFor(fill, scheme);
  const tinted = held && tone === "neutral" && !disabled && !busy;
  const ground = paint
    ? paint.ground
    : tinted
      ? hoverOver(p.surface3, fill)
      : tone === "accent"
        ? fill
        : tone === "ok"
          ? softOn(p.okSolid, STATE_WASH)
          : tone === "fail"
            ? softOn(p.failSolid, STATE_WASH)
            : raised
              ? p.surface3
              : p.surface2;
  const ink = paint
    ? paint.ink
    : tone === "accent"
      ? contrastOn(ground)
      : tone === "ok"
        ? p.okInk
        : tone === "fail" || tone === "danger"
          ? p.failInk
          : p.text;

  const shaking = useShake();
  const off = Boolean(disabled || busy);
  const press = usePress(off);
  const swell = useConfirm();
  useEffect(() => {
    if (confirm) swell.confirm();
  }, [confirm, swell.confirm]);
  useEffect(() => {
    if (shake) shaking.shake();
  }, [shake, shaking.shake]);

  // A button that turns off under the finger, or whose screen is covered by
  // the next, lets go by itself: the release may never reach it, and it would
  // come back tinted once it is on again.
  const letGo = useRef(() => {});
  letGo.current = () => {
    press.onPressOut();
    setHeld(false);
  };
  useEffect(() => {
    if (off) letGo.current();
  }, [off]);
  const nav = useContext(NavigationContext);
  useEffect(() => nav?.addListener("blur", () => letGo.current()), [nav]);

  const name = named ?? (labelKey ? glyphNameForKey(labelKey) : undefined);
  const glyph = mark ? mark(ink, tinted) : name ? <Glyph name={name} color={tinted ? tint : ink} /> : null;
  const showWord = asking || !glyph || (!glyphOnly && (labels === "text" || labels === "textGlyph"));
  const showGlyph = Boolean(glyph) && (glyphOnly || labels !== "text");
  const row = useContext(ButtonRowContext);
  const id = useId();
  const word = useRef<View>(null);
  // The question keeps the size of the words it replaces, so the second press lands where the first one did.
  const atRest = useRef<{ minWidth: number; minHeight: number } | null>(null);
  const report = row?.report;
  const fit = row?.fit ?? "roomy";
  const covers = row?.over?.id === id;
  // It keeps its place under the question, so the other lines of the row stay where they are.
  const covered = Boolean(row?.over?.under.includes(id));
  const measure = () => {
    if (covered) return;
    report?.(id, { word: showWord ? needOf(word.current) : 0, glyph: showGlyph ? GLYPH : 0, hint: Boolean(hint), snug }, asking);
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => () => report?.(id, null, false), [id, report]);
  const box = buttonBox({ glyphAlone: showGlyph && !showWord, snug, wide, fit });

  const button = (
    <AnimatedPressable
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (!asking) atRest.current = { minWidth: width, minHeight: height };
        if (!hint) row?.place(id, e.nativeEvent.layout);
      }}
      onPress={disabled ? shaking.shake : onPress}
      onPressIn={() => {
        if (disabled) return;
        press.onPressIn();
        setHeld(true);
      }}
      onPressOut={() => {
        press.onPressOut();
        setHeld(false);
      }}
      // A given false would tell a screen reader that a greyed button is available.
      disabled={busy || undefined}
      {...(covered ? OUT_OF_REACH : null)}
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ selected, disabled: off }}
      android_ripple={disabled ? undefined : { color: p.hover }}
      hitSlop={small ? SMALL_SLOP : undefined}
      style={[
        styles.button,
        small ? styles.smallButton : null,
        {
          backgroundColor: ground,
          boxShadow: tone === "accent" && !paint ? accentLight(light, fill) : undefined,
          ...corners.pill,
          overflow: under ? "hidden" : undefined,
          opacity: press.dim,
          ...box,
          // Room for the (i) over the end, which would cover the word of a
          // button as wide as its word.
          ...(hint ? { paddingEnd: HINT_ROOM } : null),
          ...(showWord ? { gap: BUTTON_FIT[fit].gap } : null),
          ...(asking ? atRest.current : null),
          // The question over its line may reach out past the row.
          ...(row && !covers ? { maxWidth: "100%" } : null),
          ...(covers ? { position: "absolute", ...row?.over?.box } : null),
          ...(covered ? { opacity: 0 } : null),
          transform: [
            { translateX: shaking.shift },
            { scale: press.scale },
            { scale: swell.scale },
          ],
        },
      ]}
    >
      {under}
      {row && showWord ? (
        <Ruler>
          <View ref={word} onLayout={measure}>
            <Text style={styles.buttonText} numberOfLines={1}>
              {label}
            </Text>
          </View>
        </Ruler>
      ) : null}
      {busy ? <ActivityIndicator color={ink} size="small" /> : showGlyph && !(showWord && fit === "words") ? glyph : null}
      {showWord ? (
        <Text style={[styles.buttonText, { color: ink }, row ? styles.buttonLines : null]} numberOfLines={row ? 2 : 1}>
          {label}
        </Text>
      ) : null}
    </AnimatedPressable>
  );
  if (!hint) {
    return (
      <>
        {covers ? <View style={{ width: atRest.current?.minWidth, height: atRest.current?.minHeight }} /> : null}
        {button}
      </>
    );
  }
  // As on the README buttons, the (i) lies over the button's end as its
  // sibling, so tapping it opens the bubble and not what the button does.
  return (
    <View
      onLayout={(e) => row?.place(id, e.nativeEvent.layout)}
      {...(covered ? OUT_OF_REACH : null)}
      style={{ flexGrow: box.flexGrow, maxWidth: row ? "100%" : undefined, opacity: covered ? 0 : undefined }}
    >
      {button}
      <View style={styles.readmeHint} pointerEvents="box-none">
        <InfoBubble tip={hint} on={tone === "neutral" || tone === "danger" ? undefined : ink} />
      </View>
    </View>
  );
}

/**
 * What GlimStone's confirm button does: the first press asks, such as "Really
 * delete?", and the second acts. Left alone it falls back after
 * CONFIRM_ARMED_MS, which a bar across it counts down, so a stray press later
 * does nothing. While a promise `act` returns is out, the question stays.
 */
export function useAsking(act: () => unknown, { verb = "delete", question, busy = false }: { verb?: ConfirmVerb; question?: string; busy?: boolean }) {
  const { lang } = useT();
  const { p, scheme } = useTheme();
  const { intensity } = useMotion();
  const words = useMemo(() => componentText(lang).confirmButton, [lang]);
  const [phase, setPhase] = useState<ConfirmPhase>("rest");
  if (phase === "done" && !busy) setPhase("rest");
  const waits = phase === "asking";
  const left = useRef(new Animated.Value(1)).current;
  // As on the web, at the motion level off, which Android's reduce motion
  // also gives, it turns red without a bar.
  const draining = waits && intensity !== "off";
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setPhase("rest"), CONFIRM_ARMED_MS);
    return () => clearTimeout(timer);
  }, [waits]);
  useEffect(() => {
    if (!draining) return;
    left.setValue(1);
    // Width is a layout property, which the native driver cannot animate.
    const drain = Animated.timing(left, { toValue: 0, duration: CONFIRM_ARMED_MS, easing: Easing.linear, useNativeDriver: false });
    drain.start();
    return () => drain.stop();
  }, [draining, left]);
  const press = () => pressConfirm(phase, act, setPhase);
  if (phase === "rest") return { press, asked: null };
  const label = confirmLabel(words, verb, question);
  const paint = armedPaint(p.failSolid, p.surface, scheme);
  return {
    press,
    asked: {
      label,
      spoken: waits ? `${label} ${words.armed}` : label,
      /** The second press is in, and what it started goes on. */
      acting: !waits,
      paint,
      drain: draining ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.confirmDrain,
            { backgroundColor: paint.drain, width: left.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
          ]}
        />
      ) : undefined,
    },
  };
}

/** GlimStone's confirm button, for what cannot be undone. */
export function ConfirmButton({
  label,
  verb,
  question,
  tone = "neutral",
  busy,
  onConfirm,
  ...rest
}: Pick<
  Parameters<typeof Button>[0],
  "label" | "labelKey" | "glyph" | "glyphOnly" | "hint" | "inWell" | "disabled" | "shake" | "spoken" | "busy"
> & {
  verb?: ConfirmVerb;
  /** A question of the caller's own, such as "Really leave?", in place of the verb's. */
  question?: string;
  tone?: "accent" | "neutral";
  onConfirm: () => unknown;
}) {
  const { press, asked } = useAsking(onConfirm, { verb, question, busy });
  if (!asked) return <Button {...rest} label={label} tone={tone} busy={busy} onPress={press} />;
  return (
    <Button
      {...rest}
      asking
      label={asked.label}
      hint={undefined}
      busy={asked.acting}
      tone="accent"
      spoken={asked.spoken}
      paint={asked.paint}
      under={asked.drain}
      onPress={press}
    />
  );
}

export interface ConfirmAsk {
  title: string;
  /** The question, then what follows from it. */
  message: string;
  confirmLabel: string;
  /** The translation key behind `confirmLabel`, which picks the glyph. */
  confirmLabelKey?: string;
  glyph?: string;
  /** Makes the confirm button a ConfirmButton asking this, for what cannot be undone. */
  verb?: ConfirmVerb;
  onConfirm: () => void;
}

/**
 * GlimStone's confirmation window, the web's ConfirmDialog: the question
 * leads, what follows from it stands under it, and Cancel sits beside the
 * action. A plain action stays neutral, since the sentence is the warning.
 */
export function ConfirmWindow({ ask, onClose }: { ask: ConfirmAsk | null; onClose: () => void }) {
  const { t } = useT();
  if (!ask) return null;
  const { question, detail } = splitQuestion(ask.message);
  const confirm = () => {
    onClose();
    ask.onConfirm();
  };
  return (
    <Sheet
      open
      centred
      title={ask.title}
      onClose={onClose}
      foot={
        <>
          <Button label={t("confirm.cancel")} labelKey="confirm.cancel" onPress={onClose} />
          {ask.verb ? (
            <ConfirmButton label={ask.confirmLabel} labelKey={ask.confirmLabelKey} glyph={ask.glyph} verb={ask.verb} tone="accent" onConfirm={confirm} />
          ) : (
            <Button label={ask.confirmLabel} labelKey={ask.confirmLabelKey} glyph={ask.glyph} onPress={confirm} />
          )}
        </>
      }
    >
      <Title>{question}</Title>
      {detail ? <Body muted>{detail}</Body> : null}
    </Sheet>
  );
}

/** A ConfirmWindow for a screen: `ask` opens it, and `window` draws it wherever the screen puts it. */
export function useConfirmWindow(): { ask: (ask: ConfirmAsk) => void; window: ReactNode } {
  const [asking, setAsking] = useState<ConfirmAsk | null>(null);
  return { ask: setAsking, window: <ConfirmWindow ask={asking} onClose={() => setAsking(null)} /> };
}

/** A wordmark's height on a README button, 1.625rem, and on the name's line above a second line, scaled to 0.53. */
export const WORDMARK = 26;
const WORDMARK_ON_SUB = 14;

/** The longest a wordmark grows on a README button, 7rem, which keeps its letters near the size of a name. */
export const WORDMARK_MOST = 112;

const ReadmeWidth = createContext<number | undefined>(undefined);

/**
 * README buttons side by side, as many across as fit at the README's width and
 * sharing the row between them, so the row reaches the card's edge on any phone.
 */
export function ReadmeRow({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [room, setRoom] = useState(0);
  const nested = useContext(OnWell);
  const width = room ? readmeWidth(room, nested) : undefined;
  return (
    <View style={[styles.readmeRow, style]} onLayout={(e) => setRoom(e.nativeEvent.layout.width)}>
      <ReadmeWidth.Provider value={width}>{children}</ReadmeWidth.Provider>
    </View>
  );
}

/**
 * A button in the shape of the README's, as GlimStone's About card has it: 46.6
 * high and 160 wide, or its share of a ReadmeRow, the brand's mark and the name
 * on the quiet ground at rest, the brand's own colour and its ink while a
 * finger is on it. A phone has no pointer to light it earlier.
 */
export function ReadmeButton({
  label,
  sub,
  mark,
  art,
  tile,
  hint,
  onPress,
  soon,
  confirm,
  chosen = false,
  wordmark = false,
  roomy = false,
}: {
  label: string;
  /** A second, smaller line under the name. */
  sub?: string;
  /** The mark in its resting colours, or in `ink` while lit. */
  mark: (lit: boolean, ink: string) => ReactNode;
  /** The mark is the vendor's own button artwork, words included. */
  art?: boolean;
  /** The lit fill and the ink that holds on it. */
  tile: { color: string; ink: string };
  /** The "(i)" at the end of the button, for what the name cannot say. */
  hint?: string;
  /** Where the route leads. Without one it is not open yet: the second line
   *  says `soon`, the button stays unlit and the mark pales, as on the web. */
  onPress?: () => void;
  soon?: string;
  /** Increment to swell once, when what the button did has landed. */
  confirm?: number;
  /** Stays lit, for the option of a choice that is picked. */
  chosen?: boolean;
  /**
   * The mark is the name written out, so it takes the name's place from where
   * a symbol starts, shrunk onto the name's line above a second line. The name
   * stays for the screen reader.
   */
  wordmark?: boolean;
  /** Half again as tall, with a larger mark and name, as in the web's picker window. */
  roomy?: boolean;
}) {
  const { p, corners } = useTheme();
  const width = useContext(ReadmeWidth) ?? README_W;
  const tight = width < README_W && !wordmark && !roomy;
  const well = useContext(OnWell);
  const press = usePress();
  const shaking = useShake();
  const swell = useConfirm();
  useEffect(() => {
    if (confirm) swell.confirm();
  }, [confirm, swell.confirm]);
  const [pressed, setPressed] = useState(false);
  const lit = pressed || chosen;
  const shut = !onPress;
  const ink = lit ? tile.ink : shut ? p.textSub : p.text;
  const button = (
    <AnimatedPressable
      onPress={onPress ?? shaking.shake}
      onPressIn={() => {
        if (shut) return;
        setPressed(true);
        press.onPressIn();
      }}
      onPressOut={() => {
        setPressed(false);
        press.onPressOut();
      }}
      accessibilityRole="button"
      accessibilityLabel={shut && soon ? `${label}, ${soon}` : label}
      accessibilityState={{ disabled: shut, selected: chosen }}
      style={[
        styles.readme,
        roomy ? styles.readmeRoomy : null,
        art ? styles.readmeArt : null,
        {
          width,
          backgroundColor: lit ? tile.color : well ? p.surface3 : p.surface2,
          ...corners.pill,
          transform: [{ translateX: shaking.shift }, { scale: press.scale }, { scale: swell.scale }],
        },
      ]}
    >
      {art ? (
        mark(lit, ink)
      ) : (
        <>
          <View
            style={[
              wordmark ? (shut || sub ? styles.readmeWordmarkOnSub : styles.readmeWordmark) : styles.readmeMark,
              roomy && !wordmark ? styles.readmeMarkRoomy : null,
              tight ? styles.readmeMarkTight : null,
              wordmark && hint ? styles.readmeWordmarkHint : null,
              shut ? styles.readmeMarkShut : null,
            ]}
          >
            {mark(lit, ink)}
          </View>
          <View
            style={[
              styles.readmeName,
              roomy && !wordmark ? styles.readmeNameRoomy : null,
              tight ? styles.readmeNameTight : null,
              wordmark ? styles.readmeNameAfterWordmark : null,
              hint ? styles.readmeNameHint : null,
            ]}
          >
            <Text
              style={[
                styles.readmeNameText,
                roomy ? styles.readmeNameTextRoomy : null,
                { color: ink },
                wordmark ? styles.readmeNameUnderWordmark : null,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {label}
            </Text>
            {(shut ? soon : sub) ? (
              <Text style={[styles.caption, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit>
                {shut ? soon : sub}
              </Text>
            ) : null}
          </View>
        </>
      )}
    </AnimatedPressable>
  );
  if (!hint) return button;
  // The (i) lies over the button's end as its sibling, so tapping it opens the
  // bubble and not what the button does.
  return (
    <View style={{ width }}>
      {button}
      <View style={styles.readmeHint} pointerEvents="box-none">
        <InfoBubble tip={hint} on={lit ? tile.ink : undefined} />
      </View>
    </View>
  );
}

// Created at module level; inside a component it would be a new type on every
// render and remount the button mid-animation.
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * The web app's switch: a track filled when on, with a knob. Drawn by hand
 * rather than with the platform Switch, so it follows the shape setting.
 */
export function Switcher({
  value,
  onChange,
  hue,
  disabled,
  refused,
  onGreyed,
}: {
  value: boolean;
  onChange: (next: boolean) => void;
  hue?: number;
  disabled?: boolean;
  /**
   * Why the switch cannot be flipped right now, as OLED while Light is chosen.
   * It keeps its state, its track dims, and a press shakes it instead.
   */
  refused?: string;
  /** Answers a press while it is greyed in place of its own shake, for a row that shakes as a whole. */
  onGreyed?: () => void;
}) {
  const { p, corners, accent, accentContrast, hueAt } = useTheme();
  const shaking = useShake();
  const grey = Boolean(disabled || refused);
  const on = (hue !== undefined ? hueAt(hue) : undefined) ?? accent;
  const fill = value ? on : p.surface3;
  return (
    <Animated.View style={{ transform: [{ translateX: shaking.shift }] }}>
      <TouchableOpacity
        activeOpacity={grey ? 1 : HELD}
        accessibilityRole="switch"
        accessibilityState={{ checked: value, disabled: grey }}
        accessibilityHint={refused}
        onPress={grey ? (onGreyed ?? shaking.shake) : () => onChange(!value)}
        style={[
          styles.track,
          {
            ...corners.pill,
            // The fill dims rather than the whole switch, so the knob still
            // shows which way it stands.
            backgroundColor: refused ? mixHex(p.surface, fill, 0.5) : fill,
            opacity: disabled ? SHUT : 1,
          },
        ]}
      >
        {/* Off, the knob takes the page's ground. On, it takes the fill's ink,
            or the light theme's pale ground vanishes into a yellow or a green. */}
        <View
          style={[
            styles.knob,
            {
              ...corners.pill,
              backgroundColor: value ? contrastOn(on) || accentContrast : p.background,
              alignSelf: value ? "flex-end" : "flex-start",
            },
          ]}
        />
      </TouchableOpacity>
    </Animated.View>
  );
}

/**
 * A switch with its label. Normally the label names the setting; with `off`
 * given, the label names the current state instead ("Permission granted" or
 * not), for a switch that reports something decided elsewhere. A changing
 * label on a real setting would read like an instruction.
 */
export function Toggle({
  label,
  off,
  hint,
  value,
  onChange,
  disabled,
  refused,
  hue,
}: {
  label: string;
  /** The label for the off state, when the row names a state. */
  off?: string;
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Why the switch cannot be flipped right now; see Switcher. */
  refused?: string;
  hue?: number;
}) {
  const { p } = useTheme();
  const shaking = useShake();
  const row = (
    <Animated.View style={{ transform: [{ translateX: shaking.shift }] }}>
      {/* A switch is one control with its words, so a press on them is answered too. */}
      <Pressable accessible={false} focusable={false} disabled={!disabled && !refused} onPress={shaking.shake}>
        <Row
          label={off !== undefined && !value ? off : label}
          hint={hint}
          control={<Switcher value={value} onChange={onChange} disabled={disabled} refused={refused} onGreyed={shaking.shake} hue={hue} />}
        />
      </Pressable>
    </Animated.View>
  );
  if (!refused) return row;
  // A finger has no hover to find a bubble with, so the reason stands under
  // the row, as on a touch screen on the web.
  return (
    <View>
      {row}
      <Text style={[styles.refusal, { color: p.textSub }]}>{refused}</Text>
    </View>
  );
}

/**
 * The segments of a selector, in a groove one surface deeper and always on one
 * line, with the chosen one filled with the accent. ChoiceRow and Selector
 * measure the labels and give it its width. Under the rainbow the
 * selectors on a screen count through the palette in the order they stand, so
 * `hue` is this one's place among them.
 */
export function Choice<T extends string>({
  options,
  value,
  onChange,
  hue,
  disabled,
  byContent,
  style,
}: {
  /**
   * `hint` puts an (i) in its segment that explains that one option. `mark`
   * is drawn in place of the label, which is then only read out. `glyph`
   * names a glyph, or draws one of the screen's own, that stands beside the
   * label or for it, as the label setting says, like a button's. A
   * `disabled` option is dimmed and cannot be chosen; the screen says why.
   */
  options: {
    value: T;
    label: string;
    hint?: string;
    mark?: (ink: string) => ReactNode;
    glyph?: string | ((ink: string) => ReactNode);
    disabled?: boolean;
  }[];
  value: T;
  onChange: (next: T) => void;
  hue?: number;
  /** Dimmed and shut, but still showing the value in force. */
  disabled?: boolean;
  /** Each segment as wide as its label, for labels of very different lengths that even shares would cut short. */
  byContent?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { p, corners, selection } = useTheme();
  const chosen = selection(hue);
  const track = useContext(OnWell) ? p.surface3 : p.surface2;
  return (
    <View
      style={[
        styles.well,
        { backgroundColor: track, ...corners.pill },
        disabled ? styles.dimmed : null,
        style,
      ]}
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <Segment
            key={option.value}
            option={option}
            on={on}
            chosen={chosen}
            byContent={byContent}
            shut={disabled || option.disabled}
            onPress={() => onChange(option.value)}
          />
        );
      })}
    </View>
  );
}

/** One segment of a selector, giving way and dimming under a finger. */
function Segment({
  option,
  on,
  chosen,
  byContent,
  shut = false,
  onPress,
}: {
  option: { label: string; hint?: string; mark?: (ink: string) => ReactNode; glyph?: string | ((ink: string) => ReactNode); disabled?: boolean };
  on: boolean;
  chosen: Selection;
  byContent?: boolean;
  /** It cannot be chosen, by itself or because the whole selector is greyed. */
  shut?: boolean;
  onPress: () => void;
}) {
  const { p, corners, labels } = useTheme();
  const press = usePress(option.disabled);
  const shaking = useShake();
  const ink = on ? chosen.ink : p.textSub;
  const face = segmentFace(option, labels);
  const glyphInk = on ? chosen.glyph : ink;
  const glyph = !face.glyph ? null : typeof option.glyph === "string" ? <Glyph name={option.glyph} color={glyphInk} /> : option.glyph?.(glyphInk);
  const word = face.word;
  return (
    <AnimatedPressable
      onPress={shut ? shaking.shake : onPress}
      onPressIn={shut ? undefined : press.onPressIn}
      onPressOut={press.onPressOut}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled: shut }}
      accessibilityLabel={word ? undefined : option.label}
      style={[
        styles.segment,
        option.hint || (glyph && word) ? styles.segmentRow : null,
        corners.pill,
        byContent ? styles.segmentOwn : styles.segmentShared,
        { opacity: press.dim, transform: [{ translateX: shaking.shift }, { scale: press.scale }] },
      ]}
    >
      {on ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, corners.pill, chosen.fill]} /> : null}
      {option.mark ? option.mark(ink) : glyph}
      {word ? (
        <Text
          // adjustsFontSizeToFit would shrink a long label, but on Android it
          // breaks the word onto a second line instead.
          numberOfLines={1}
          style={[styles.segmentText, { color: ink }, on ? styles.chosenText : null]}
        >
          {option.label}
        </Text>
      ) : null}
      {/* Its own press target, so reading it does not choose it. */}
      {option.hint ? <InfoBubble tip={option.hint} on={on ? ink : undefined} /> : null}
    </AnimatedPressable>
  );
}

/**
 * A colour swatch, sized by its row. The current one is marked by a ring of
 * nested views rather than a border.
 */
export function Swatch({
  hex,
  selected,
  onPress,
  label,
}: {
  hex: string;
  selected: boolean;
  onPress: () => void;
  label: string;
}) {
  const { p, corners } = useTheme();
  return (
    <TouchableOpacity
      activeOpacity={HELD}
      accessibilityLabel={label}
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.swatchRing, { ...corners.pill, backgroundColor: selected ? p.text : "transparent" }]}
    >
      <View
        style={[
          styles.swatchGap,
          { ...corners.pill, backgroundColor: selected ? p.surface : "transparent" },
        ]}
      >
        <View style={[styles.swatchFill, { ...corners.pill, backgroundColor: hex }]} />
      </View>
    </TouchableOpacity>
  );
}

/**
 * The round mark a row is picked with, never a switch or a checkbox: grey at
 * rest, filled and ticked once its row is chosen. A touch screen has no hover
 * to bring it in, so it stays in view. On a row filled with the accent it
 * swaps its colours, the fill's ink with the tick in the accent.
 */
export function SelectMark({ on }: { on: boolean }) {
  const { p, corners, accent } = useTheme();
  const fill = useContext(OnFill);
  const ground = on ? (fill ?? accent) : p.surface3;
  return (
    <View style={[styles.mark, { ...corners.pill, backgroundColor: ground }]}>
      {on ? <Glyph name="IconCheck" color={fill ? accent : contrastOn(accent)} size={12} /> : null}
    </View>
  );
}

/**
 * A row that is picked by tapping it, its mark at the start. At rest it has no
 * ground of its own; a picked row is filled as every selection is, its words in
 * the fill's ink, so no edge line marks it.
 */
export function PickRow({
  on,
  onPress,
  label,
  disabled,
  children,
}: {
  on: boolean;
  onPress: () => void;
  /** What a screen reader says for the row. */
  label?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { p, corners, selection } = useTheme();
  const chosen = selection();
  return (
    <GreyPress
      onPress={onPress}
      grey={disabled}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      android_ripple={{ color: p.hover }}
      style={[styles.pickRow, on ? chosen.fill : null, corners.control]}
    >
      <OnFill.Provider value={on ? chosen.ink : null}>
        <SelectMark on={on} />
        <View style={styles.pickBody}>{children}</View>
      </OnFill.Provider>
    </GreyPress>
  );
}

/**
 * A heading that shows or hides the card under it. GlimStone opens nothing in
 * place (rule 26), and the parts of the job screen under its job card are the
 * one exception: what it syncs, the sync, the connection, the safety brakes and
 * the usual run.
 */
export function Disclosure({
  label,
  hint,
  open,
  onToggle,
  children,
}: {
  label: string;
  hint?: string;
  open: boolean;
  onToggle: (open: boolean) => void;
  children: ReactNode;
}) {
  const { p, corners } = useTheme();
  const { intensity } = useMotion();
  return (
    <>
      <Press
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          animateNext(intensity);
          onToggle(!open);
        }}
        android_ripple={{ color: p.hover }}
        style={[styles.disclosure, corners.control]}
      >
        <View style={styles.disclosureHead}>
          <Text style={[styles.disclosureText, { color: p.text }]}>{label}</Text>
          {hint ? <InfoBubble tip={hint} /> : null}
        </View>
        {/* Down while shut and up while open, the way the web's fold turns. */}
        <View style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}>
          <Glyph name="IconExpand" color={p.textSub} size={14} />
        </View>
      </Press>
      {open ? children : null}
    </>
  );
}

/**
 * GlimStone's empty state, in place of a list or a card that holds nothing:
 * its picture and what is missing, with anything more in the (i). Without a
 * picture it stands for a page that still waits or could not read, and
 * `detail` says why. `nested` sits inside a card, otherwise it is one.
 */
export function Empty({
  title,
  detail,
  hint,
  art,
  signIn = false,
  nested = false,
}: {
  title: string;
  detail?: string;
  hint?: string;
  /** The picture of what is missing, the web's own. */
  art?: PictureKind;
  /** On a card about signing in, whose pictures stand smaller. */
  signIn?: boolean;
  nested?: boolean;
}) {
  const theme = useTheme();
  const { p } = theme;
  const body = (
    <View style={[styles.empty, nested ? styles.emptyNested : null]}>
      {art ? <EmptyPicture kind={art} height={signIn ? SIGN_IN_PICTURE_HEIGHT : PICTURE_HEIGHT} theme={theme} /> : null}
      <View style={styles.emptyName}>
        <Text style={[styles.emptyTitle, { color: p.textMuted }]}>{title}</Text>
        {hint ? <InfoBubble tip={hint} /> : null}
      </View>
      {detail ? <Text style={[styles.emptyHint, { color: p.textMuted }]}>{detail}</Text> : null}
    </View>
  );
  const onPage = useContext(OnPage);
  if (nested) return body;
  const card = <Card style={styles.emptyCard}>{body}</Card>;
  return onPage ? card : <Page>{card}</Page>;
}

/**
 * A scrolling page. `fab` adds room at the bottom so a floating button does
 * not cover the last row, and `spread` lets a page of lists use the width
 * beside the side bar.
 */
export function Page({
  children,
  fab,
  spread,
  grow,
  scroll,
  scrollEnabled,
}: {
  children: ReactNode;
  fab?: boolean;
  spread?: boolean;
  /** Lets a child with flex 1 take the height the page leaves free. */
  grow?: boolean;
  /** From usePageScroll, for a page that brings a part of itself into view. */
  scroll?: PageScroll;
  /** False while something on the page is carried, so the page stays under the finger. */
  scrollEnabled?: boolean;
}) {
  const { p } = useTheme();
  const motion = useScrollMotion();
  const own = usePageScroll();
  const { scroller, inner } = scroll ?? own;
  const keyboard = useKeyboardCover(scroller, inner);
  const room = useSideRoom(space.lg, spread);
  const top = pageTop(useTitled());
  return (
    <Animated.View ref={keyboard.frame} style={[motion.style, { paddingBottom: keyboard.covered }]}>
      <ScrollView
        ref={scroller}
        innerViewRef={inner as RefObject<View>}
        onLayout={keyboard.onLayout}
        {...motion.scroll}
        scrollEnabled={scrollEnabled}
        style={{ backgroundColor: p.background }}
        contentContainerStyle={[styles.page, { paddingHorizontal: room, paddingTop: top }, fab ? styles.fabRoom : null, grow ? styles.grow : null]}
        keyboardShouldPersistTaps="handled"
      >
        <OnPage.Provider value>
          <Arrival.Provider value={motion.line}>{children}</Arrival.Provider>
        </OnPage.Provider>
      </ScrollView>
    </Animated.View>
  );
}

/** Whether the page stands under a title row, which a tab's first page beside the side bar has not. */
function useTitled(): boolean {
  const nav = useContext(NavigationContext);
  const route = useContext(NavigationRouteContext);
  const { wide } = useFrame();
  const first = route !== undefined && nav?.getState()?.routes[0]?.key === route.key;
  return titleRow(wide, first, 0).shown;
}

/**
 * Gives up the part of a page the keyboard covers and scrolls the focused
 * field, with the control under it, into what is left. An app targeting API
 * 35 or later is drawn edge to edge, so Android no longer shrinks the window
 * for the keyboard. Only the page on screen answers, since a tab keeps its
 * pages mounted.
 */
function useKeyboardCover(scroller: RefObject<ScrollView | null>, inner: RefObject<View | null>) {
  const nav = useContext(NavigationContext);
  const { ms } = useMotion();
  const frame = useRef<View>(null);
  const [covered, setCovered] = useState(0);
  const now = useRef(0);
  const top = useRef(0);
  // A new cover is scrolled to once the shorter scroll view is laid out,
  // since before that it cannot scroll far enough for a field near the end.
  const pending = useRef(false);

  /** Scrolls the focused field and the room under it into the visible height, and leaves them if they are in sight. */
  const reveal = useCallback(
    (visible: number) => {
      const field = TextInput.State.currentlyFocusedInput();
      if (!field || !inner.current) return;
      field.measureLayout(
        inner.current,
        (_x, y, _w, h) =>
          field.measureInWindow((_wx, onScreen) => {
            const to = revealScroll(y, h, top.current + y - onScreen, visible, TOUCH + space.xl);
            if (to !== null) scroller.current?.scrollTo({ y: to, animated: ms.layout > 0 });
          }),
        () => {},
      );
    },
    [scroller, inner, ms.layout],
  );

  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (e) => {
      if (nav && !nav.isFocused()) return;
      frame.current?.measureInWindow((_x, y, _w, height) => {
        top.current = y;
        const next = Math.max(0, y + height - e.endCoordinates.screenY);
        if (next === now.current) {
          reveal(height - next);
          return;
        }
        now.current = next;
        pending.current = true;
        setCovered(next);
      });
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      now.current = 0;
      setCovered(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [nav, reveal]);

  const onLayout = (e: LayoutChangeEvent) => {
    if (!pending.current) return;
    pending.current = false;
    reveal(e.nativeEvent.layout.height);
  };

  return { frame, covered, onLayout };
}

/**
 * How much of a dialog's ground the keyboard covers, for a dialog that has to
 * keep its field above it. A Modal is not shrunk for the keyboard any more
 * than a page is.
 */
export function useKeyboardOverlap() {
  const ground = useRef<View>(null);
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", (e) => {
      ground.current?.measureInWindow((_x, y, _w, height) =>
        setCovered(Math.max(0, y + height - e.endCoordinates.screenY)),
      );
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => setCovered(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return { ground, covered };
}

export type PageScroll = ReturnType<typeof usePageScroll>;

/**
 * Lets a page scroll to one of its parts, such as the field a refused save
 * names. `reveal` takes a ref to a view anywhere inside the page.
 */
export function usePageScroll() {
  const { ms } = useMotion();
  const scroller = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  const animated = ms.layout > 0;
  const reveal = useCallback(
    (target: RefObject<View | null>) => {
      const box = inner.current;
      if (!box || !target.current) return;
      target.current.measureLayout(
        box,
        (_x, y) => scroller.current?.scrollTo({ y: Math.max(0, y - space.xl), animated }),
        () => {},
      );
    },
    [animated],
  );
  return { scroller, inner, reveal };
}

/** The room every page keeps below its last row, so a floating button covers nothing. */
export const FAB_ROOM = 96;

/**
 * The floating button at the bottom right, where the thumb rests. Above the
 * bar it shows its glyph alone in every label mode and its label is what a
 * screen reader says; a key with no glyph keeps its word.
 */
export function Fab({
  label,
  labelKey,
  ask,
  spot,
  onPress,
}: {
  label: string;
  /** The translation key that picks the glyph. */
  labelKey?: string;
  /** Asks for a second press, for what cannot be undone. */
  ask?: ConfirmVerb;
  /** Where it stands, for a menu that opens beside it. */
  spot?: RefObject<View | null>;
  onPress: () => void;
}) {
  const { p, corners, accent } = useTheme();
  const press = usePress();
  const inset = floatingInset(useFrame());
  const { press: confirm, asked } = useAsking(onPress, { verb: ask });
  const ink = asked?.paint.ink ?? contrastOn(accent);
  const name = labelKey && !asked ? glyphNameForKey(labelKey) : undefined;

  return (
    <View ref={spot} collapsable={false} style={[styles.fabSpot, { right: inset.end, bottom: inset.bottom }]} pointerEvents="box-none">
      <AnimatedPressable
        onPress={ask ? confirm : onPress}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        accessibilityRole="button"
        accessibilityLabel={asked?.spoken ?? label}
        android_ripple={{ color: p.hover, borderless: false }}
        style={[
          styles.fab,
          {
            backgroundColor: asked?.paint.ground ?? accent,
            overflow: asked ? "hidden" : undefined,
            // A pill radius on a square box is a circle.
            ...corners.pill,
            paddingHorizontal: name ? 0 : space.lg,
            width: name ? TOUCH + space.sm : undefined,
            opacity: press.dim,
            transform: [{ scale: press.scale }],
          },
        ]}
      >
        {asked?.drain}
        {name ? (
          <Glyph name={name} color={ink} size={name === "IconClose" ? 20 : 24} />
        ) : (
          <Text numberOfLines={1} style={[styles.fabText, { color: ink }]}>
            {asked?.label ?? label}
          </Text>
        )}
      </AnimatedPressable>
    </View>
  );
}

/**
 * A container for a list and a floating button as siblings, so the button
 * does not scroll with the rows.
 */
export function Floating({ children }: { children: ReactNode }) {
  return <View style={styles.screen}>{children}</View>;
}

const SMALL_BUTTON = 36;
const SMALL_SLOP = { top: (TOUCH - SMALL_BUTTON) / 2, bottom: (TOUCH - SMALL_BUTTON) / 2 };

const NOTCH_LIFT = {
  elevation: 3,
  shadowColor: "#000",
  shadowOpacity: 0.25,
  shadowRadius: 3,
  shadowOffset: { width: 0, height: 1 },
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  page: { padding: space.lg, gap: space.md },
  grow: { flexGrow: 1 },
  card: { padding: space.lg, gap: space.sm, overflow: "hidden" },
  cardRoom: { marginTop: space.xxl - space.md },
  edge: { position: "absolute", left: 0, top: 0, bottom: 0, width: 4 },

  // With the page's gap, 32 between stacked cards, which clears the notch:
  // the badge is 22 tall and overlaps the edge by 11.
  notchWrap: { marginTop: space.xxl - space.md },
  notchCard: { paddingTop: space.xl, paddingBottom: space.md, paddingHorizontal: space.lg, gap: space.sm },
  notch: {
    position: "absolute",
    top: -11,
    left: space.lg,
    // No `right`, which would stretch the badge across the card; the cap keeps
    // a long title on it.
    maxWidth: "90%",
    minHeight: 22,
    paddingHorizontal: space.md,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    ...NOTCH_LIFT,
  },
  // Without cards it lies on the ground with no surface of its own, as on the web.
  notchAction: {
    position: "absolute",
    top: -11,
    end: space.lg,
    minHeight: 22,
    justifyContent: "center",
  },
  notchLift: NOTCH_LIFT,
  notchText: { fontSize: text.meta, fontWeight: "500", textTransform: "uppercase", letterSpacing: 1.2, flexShrink: 1 },
  // Letter spacing follows the last character and would push a lone digit off centre.
  notchNumber: { letterSpacing: 0, fontVariant: ["tabular-nums"] },
  // The title badge stands after the number badge, a small gap apart.
  notchAfterStep: { left: space.lg + 37, maxWidth: "76%" },

  // A finger's height from end to end, on the 4px grid whatever the row holds.
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH, paddingVertical: space.xs },
  rowText: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm },

  heading: { fontSize: text.status, fontWeight: "600" },
  title: { fontSize: text.title, fontWeight: "600" },
  body: { fontSize: text.body },
  caption: { fontSize: text.subline, lineHeight: 18 },
  pair: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  pairLabel: { fontSize: text.body, flexShrink: 0 },
  pairValue: { fontSize: text.body, fontWeight: "600", flex: 1, textAlign: "right" },
  axis: { fontSize: text.meta, fontWeight: "500" },
  rowLabel: { fontSize: text.body, fontWeight: "600", flexShrink: 1 },
  sub: { gap: space.sm },
  // A card's room above it, a finger's height.
  disclosure: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: TOUCH, marginTop: space.xxl - space.md, paddingHorizontal: space.xs },
  disclosureHead: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.xs },
  disclosureText: { flexShrink: 1, fontSize: text.section, fontWeight: "600" },
  subFilled: { padding: space.lg },
  subInSheet: { marginTop: space.sm },
  subHead: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 24 },
  subTitle: { flexShrink: 1, fontSize: text.section, fontWeight: "600" },
  axisRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  mono: { fontFamily: "monospace", fontSize: text.meta },

  // GlimStone's widest instance card is 32rem, so a tablet held sideways does
  // not stretch it across the whole column.
  instance: { flexDirection: "row", overflow: "hidden", maxWidth: 512 },
  instanceStrip: { width: 72, alignItems: "center", justifyContent: "center", paddingVertical: space.lg },
  instanceBody: { flex: 1, minWidth: 0, padding: space.lg, gap: space.md },
  instanceMain: { gap: space.xs },
  // The badges go under the name when the two do not fit one line, so the
  // name is never cut short.
  instanceName: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", columnGap: space.md, rowGap: space.xs },
  instanceTitle: { flexShrink: 1 },
  instanceBadges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm, marginStart: "auto" },
  eyebrow: { fontSize: text.meta, fontWeight: "500" },
  instanceFigures: { flexDirection: "row", flexWrap: "wrap", columnGap: space.xl, rowGap: space.sm, marginTop: space.xs },
  figureValue: { fontSize: text.body, fontWeight: "600", fontVariant: ["tabular-nums", "lining-nums"] },
  instanceActs: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: space.sm },
  // Below this width the words would break one per line, so the button goes
  // under them.
  instanceNote: { flexGrow: 1, flexShrink: 1, flexBasis: 112, minWidth: 0 },

  cardHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  cardHeadWrap: { flexWrap: "wrap" },
  cardHeadMark: { width: 36, alignItems: "center" },
  // A long name yields to the badge and menu beside it.
  cardHeadTitle: { fontSize: text.title, fontWeight: "600", flexShrink: 1 },
  cardHeadNamed: { flexGrow: 1, flexBasis: 120 },
  // A row of its own, so a column sets the badge at its start and a taller row
  // still has it in the middle.
  badgePlace: { flexDirection: "row", alignItems: "center", flexShrink: 0 },
  badge: { paddingHorizontal: 7, paddingVertical: 2, flexShrink: 0 },
  // GlimStone's 1.5rem row badge.
  badgeInRow: { height: 24, paddingHorizontal: 10, paddingVertical: 0, justifyContent: "center" },
  badgeGround: { flexShrink: 0 },
  badgeText: { fontSize: text.meta, fontWeight: "600", letterSpacing: 0.2 },
  // The fill is a share of the track's width, so the track has to take the
  // full width even in a column that packs its children to the start.
  meter: { height: 6, overflow: "hidden", alignSelf: "stretch" },
  meterFill: { height: "100%" },
  sloshEnd: { position: "absolute", left: "100%", top: 0, bottom: 0, borderTopRightRadius: 999, borderBottomRightRadius: 999 },
  bubble: { width: 18, height: 18, alignItems: "center", justifyContent: "center" },
  bubbleIdle: { opacity: 0.8 },
  tipGround: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.lg,
  },
  tipCard: { maxWidth: 320, padding: space.lg },
  tipText: { fontSize: text.body, lineHeight: text.body + 6 },

  // The bottom bar reserves its own height, so `space.lg` clears it.
  fabSpot: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  fab: {
    minHeight: TOUCH + space.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    elevation: 6,
  },
  fabText: { fontSize: text.body, fontWeight: "600" },
  fabRoom: { paddingBottom: FAB_ROOM },

  button: {
    minHeight: TOUCH,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  smallButton: { minHeight: SMALL_BUTTON, paddingVertical: space.xs },
  buttonText: { fontSize: text.body, fontWeight: "600", flexShrink: 1 },
  buttonLines: { textAlign: "center" },
  confirmDrain: { position: "absolute", top: 0, bottom: 0, start: 0 },
  // The README's proportions: the mark 24 in from the start, the name from 63.
  readmeRow: { flexDirection: "row", flexWrap: "wrap", gap: README_GAP },
  readme: { height: 46.6, overflow: "hidden", justifyContent: "center" },
  // Vendor artwork keeps the README's width inside a wider button, and its
  // start, so its words line up with the names of the buttons beside it.
  readmeArt: { alignItems: "flex-start" },
  readmeMark: { position: "absolute", start: 24, top: 10.8, width: 32, height: 25 },
  readmeName: { flex: 1, justifyContent: "center", marginStart: 63, marginEnd: 10 },
  readmeNameText: { fontSize: text.body, fontWeight: "700" },
  readmeNameHint: { marginEnd: 28 },
  readmeRoomy: { height: 70 },
  readmeMarkRoomy: { start: 16, top: 15, width: 48, height: 40 },
  readmeNameRoomy: { marginStart: 76 },
  readmeMarkTight: { start: 10 },
  readmeNameTight: { marginStart: 48, marginEnd: 8 },
  readmeNameTextRoomy: { fontSize: text.title },
  readmeMarkShut: { opacity: SHUT },
  // GlimStone's wordmark box: 0.875rem in, and centred on the button or, with
  // a second line, on the name's line, 0.4375rem above the middle.
  readmeWordmark: { position: "absolute", start: 14, end: 14, top: (46.6 - WORDMARK) / 2, height: WORDMARK, alignItems: "flex-start", justifyContent: "center" },
  readmeWordmarkOnSub: {
    position: "absolute",
    start: 14,
    end: 14,
    top: 46.6 / 2 - 7 - WORDMARK_ON_SUB / 2,
    height: WORDMARK_ON_SUB,
    alignItems: "flex-start",
    justifyContent: "center",
  },
  readmeWordmarkHint: { end: 28 },
  readmeNameAfterWordmark: { marginStart: 14 },
  readmeNameUnderWordmark: { opacity: 0 },
  readmeHint: { position: "absolute", top: 0, bottom: 0, end: 10, justifyContent: "center" },

  track: { width: 36, height: 20, padding: 2, justifyContent: "center" },
  knob: { width: 16, height: 16 },
  refusal: { fontSize: text.meta, paddingBottom: space.sm },

  well: { flexDirection: "row", padding: 2, gap: 2, alignSelf: "stretch" },
  // Centred for when the groove stretches to a neighbouring button's height.
  segment: {
    paddingVertical: space.sm,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentShared: { flex: 1, minWidth: 0 },
  // Not `flex`, which would set the basis to zero and let a label be squeezed.
  segmentOwn: { flexGrow: 1, flexShrink: 0, flexBasis: "auto" },
  // 16 high in a 32 segment, 36 with the groove, as GlimStone pins it.
  segmentText: { fontSize: text.meta, lineHeight: 16, fontWeight: "500", flexShrink: 1 },
  chosenText: { fontWeight: "600" },
  segmentRow: { flexDirection: "row", gap: 4 },

  swatchRing: { flex: 1, maxWidth: 32, aspectRatio: 1, alignItems: "center", justifyContent: "center" },
  swatchGap: { width: "88%", height: "88%", alignItems: "center", justifyContent: "center" },
  swatchFill: { width: "86%", height: "86%" },

  dimmed: { opacity: 0.4 },
  held: { opacity: HELD },
  // The notch's room above, the card's padding at its sides and ends.
  listTop: { height: space.xl },
  listPiece: { paddingHorizontal: space.lg },
  listEnd: { height: space.md },
  sheetGround: { flex: 1, justifyContent: "flex-end" },
  sheet: { maxHeight: "88%", overflow: "hidden", elevation: 8 },
  sheetHead: { paddingHorizontal: space.lg, paddingTop: space.lg },
  sheetTitle: { flexDirection: "row", alignItems: "center", gap: space.xs, alignSelf: "flex-start", paddingHorizontal: space.md, paddingVertical: 3 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  // The panel runs the window's height, so Close rests at its foot.
  panelGround: { flex: 1, flexDirection: "row", justifyContent: "flex-end" },
  panel: { alignSelf: "stretch", overflow: "hidden", elevation: 8 },
  panelScroll: { flex: 1 },
  dialogGround: { flex: 1, alignItems: "center", justifyContent: "center" },
  dialog: { width: "100%", maxWidth: COLUMN, maxHeight: "100%", overflow: "hidden", elevation: 8 },
  sheetBody: { padding: space.lg, gap: space.md },
  sheetFoot: { padding: space.lg, paddingTop: 0 },
  mark: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  pickRow: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md },
  pickBody: { flex: 1, minWidth: 0, gap: space.xs },
  // GlimStone's empty state: 24 round it and 12 between its parts.
  empty: { padding: space.xl, gap: space.md, alignItems: "center" },
  emptyNested: { ...NESTED_EMPTY, justifyContent: "center" },
  emptyCard: { padding: 0 },
  emptyName: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, maxWidth: "100%" },
  emptyTitle: { flexShrink: 1, fontSize: text.body, lineHeight: 20, textAlign: "center" },
  emptyHint: { fontSize: text.subline, lineHeight: 20, textAlign: "center", maxWidth: 520 },
});

export { GLYPH };
