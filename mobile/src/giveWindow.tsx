import { useRef, useState, type ComponentRef } from "react";
import {
  ActivityIndicator,
  codegenNativeCommands,
  type HostComponent,
  Modal,
  type NativeSyntheticEvent,
  requireNativeComponent,
  StyleSheet,
  View,
  type ViewProps,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { COFFEE_LOGO_SVG, PAYPAL_LOGO_SVG } from "@glimstone/core/appMarks";
import { ButtonRow } from "./buttonRow";
import { giveBack, type GiveBrand, givePage, type GiveState } from "./givePage";
import { useT } from "./i18n";
import { useMotion } from "./motion";
import { space, TILE } from "./theme";
import { Body, Button, useKeyboardOverlap, useTheme } from "./ui";

type PageProps = ViewProps & { address: string; onPage: (e: NativeSyntheticEvent<GiveState>) => void };
type PageRef = ComponentRef<HostComponent<PageProps>>;

/** The web view of GiveWeb.kt. */
const Page = requireNativeComponent<PageProps>("ArrowLoopGiveWeb");
const page = codegenNativeCommands<{ back: (on: PageRef) => void }>({ supportedCommands: ["back"] });

const FRESH: GiveState = { state: "loading", back: false };

const LOGO = {
  coffee: {
    name: "Buy Me a Coffee",
    xml: COFFEE_LOGO_SVG.replace(/var\(--mark-ink, var\(--brand-coffee\)\)|currentColor/g, TILE.coffee.ink),
    ground: TILE.coffee.color,
    ratio: 712 / 135,
  },
  paypal: { name: "PayPal", xml: PAYPAL_LOGO_SVG, ground: "#ffffff", ratio: 177 / 48 },
};

/**
 * A provider's payment page in a window of the app. Only Close and the back
 * button end it, so a stray tap cannot throw away a payment half filled in.
 */
export function GiveWindow({ brand, onClose }: { brand: GiveBrand; onClose: () => void }) {
  const { t } = useT();
  const { p, corners, accent } = useTheme();
  const { ms } = useMotion();
  const inset = useSafeAreaInsets();
  const keyboard = useKeyboardOverlap();
  const web = useRef<PageRef>(null);
  const [now, setNow] = useState(FRESH);
  const logo = LOGO[brand];

  const back = () => {
    if (giveBack(now) === "page" && web.current) page.back(web.current);
    else onClose();
  };
  return (
    <Modal visible transparent animationType={ms.fade ? "fade" : "none"} onRequestClose={back}>
      <View
        ref={keyboard.ground}
        style={[
          styles.ground,
          {
            backgroundColor: p.scrim,
            paddingTop: inset.top + space.sm,
            paddingBottom: Math.max(inset.bottom, space.sm) + keyboard.covered,
            paddingLeft: inset.left + space.sm,
            paddingRight: inset.right + space.sm,
          },
        ]}
      >
        <View style={[styles.card, { backgroundColor: p.surface, ...corners.card }]}>
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={logo.name}
            style={[styles.head, { backgroundColor: logo.ground }]}
          >
            <SvgXml xml={logo.xml} width={LOGO_HEIGHT * logo.ratio} height={LOGO_HEIGHT} />
          </View>
          {now.state === "failed" ? (
            <View style={styles.failed}>
              <Body>{t("failure.unreachable")}</Body>
            </View>
          ) : (
            // The providers' pages are light in every theme, and so is the box behind them.
            <View style={styles.page}>
              <Page ref={web} style={styles.web} address={givePage(brand)} onPage={(e) => setNow(e.nativeEvent)} />
              {now.state === "loading" ? (
                <View style={styles.loading} pointerEvents="none">
                  <ActivityIndicator color={accent} size="large" />
                </View>
              ) : null}
            </View>
          )}
          <ButtonRow foot style={styles.foot}>
            {now.state === "failed" ? (
              <Button label={t("pick.retry")} labelKey="pick.retry" onPress={() => setNow(FRESH)} />
            ) : null}
            <Button label={t("common.close")} labelKey="common.close" onPress={onClose} />
          </ButtonRow>
        </View>
      </View>
    </Modal>
  );
}

const LOGO_HEIGHT = 28;

const styles = StyleSheet.create({
  ground: { flex: 1, alignItems: "center" },
  card: { flex: 1, width: "100%", maxWidth: 560, overflow: "hidden" },
  head: { height: 64, alignItems: "center", justifyContent: "center" },
  page: { flex: 1, backgroundColor: "#ffffff" },
  web: { flex: 1 },
  loading: { position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  failed: { flex: 1, padding: space.lg, justifyContent: "center" },
  foot: { padding: space.lg },
});
