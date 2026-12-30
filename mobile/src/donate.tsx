import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import Svg, { Path, Rect, SvgXml } from "react-native-svg";

import { CRYPTO_COINS, type CryptoCoin, type CryptoNetwork } from "../../web/src/lib/donate";
import { buildQR } from "../../web/src/lib/qr";
import { ButtonRow } from "./buttonRow";
import { coinMarkXml, coinTile } from "./coinMarks";
import { useT } from "./i18n";
import { engine } from "./engine";
import { animateNext, useMotion } from "./motion";
import { contrastOn, space, text, TOUCH } from "./theme";
import { Button, useTheme } from "./ui";

/**
 * The crypto donation dialog, built from the web app's lib/donate.ts and
 * lib/qr.ts so the addresses cannot drift apart. Every network offered carries
 * its own address. The code sits above the picker, so what somebody came to
 * scan stays in place while the picker changes it.
 */
export function CryptoDonate({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const { p, corners, scheme, accent, selection } = useTheme();
  const { intensity: motion } = useMotion();
  const [coin, setCoin] = useState<CryptoCoin>(CRYPTO_COINS[0]!);
  const [network, setNetwork] = useState<CryptoNetwork>(CRYPTO_COINS[0]!.networks[0]!);
  const [copied, setCopied] = useState(false);
  // Counts the copies, so a second one swells the button again.
  const [copies, setCopies] = useState(0);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(id);
  }, [copied]);

  const { width, height } = useWindowDimensions();
  // As large as a phone held up to this one reads at a glance, less the room
  // the window and its two wells take on either side.
  const qr = Math.min(QR_MAX, width - 6 * space.lg);
  const picked = CRYPTO_COINS.findIndex((c) => c.id === coin.id);
  // The mark stands at half the tile's height, as on the web.
  const [tile, setTile] = useState(0);
  const mark = tile > 0 ? Math.round(tile / 2) : 22;
  const lead = coinTile(coin.id) ?? { color: accent, ink: contrastOn(accent) };
  const leadMark = coinMarkXml(coin.id, scheme, lead.ink);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.ground, { backgroundColor: p.scrim }]} onPress={onClose}>
        {/* Swallows presses so a tap inside does not close the dialog. */}
        <Pressable
          onPress={() => {}}
          style={[styles.card, { backgroundColor: p.surface, ...corners.card }]}
        >
          {/* The picked coin's mark stands for the title. A screen too short for
              the band spells the title out. */}
          {height < SHORT ? (
            <View style={styles.titleRow}>
              <View style={[styles.title, { backgroundColor: accent, ...corners.pill }]}>
                <Text style={[styles.titleText, { color: contrastOn(accent) }]} numberOfLines={2}>
                  {t("about.cryptoTitle")}
                </Text>
              </View>
            </View>
          ) : (
            <View
              accessible
              accessibilityRole="header"
              accessibilityLabel={t("about.cryptoTitle")}
              style={[styles.lead, { backgroundColor: lead.color }]}
            >
              {leadMark ? <SvgXml xml={leadMark} width={LEAD_MARK} height={LEAD_MARK} /> : null}
            </View>
          )}

          {/* The middle shrinks on a short screen, so the footer stays visible. */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            <View style={[styles.answer, { backgroundColor: p.surface2, ...corners.control }]}>
              <QR value={network.address} size={qr} />

              {/* Never shortened: an address is checked by eye before sending. */}
              <Text selectable style={[styles.address, { color: p.text }]}>
                {network.address}
              </Text>

              {/* Shown even for a coin with one chain, since it also names the
                  network the address belongs to. */}
              <View
                style={styles.chains}
                accessibilityRole="radiogroup"
                accessibilityLabel={t("about.cryptoNetworks")}
              >
                {coin.networks.map((n, i) => {
                  const on = n.id === network.id;
                  const chosen = selection(i);
                  return (
                    <Pressable
                      key={n.id}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      onPress={() => {
                        // The address and note change length, so the box resizes.
                        animateNext(motion);
                        setNetwork(n);
                        setCopied(false);
                      }}
                      style={[
                        styles.chain,
                        {
                          ...corners.pill,
                          backgroundColor: p.surface3,
                          ...(on ? chosen.fill : null),
                        },
                      ]}
                    >
                      <Text style={[styles.chainText, { color: on ? chosen.ink : p.textSub }]}>
                        {n.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Says, for example, that a chain needs no memo, which donors who
                  know exchanges would otherwise look for. */}
              {network.noteKey ? (
                <Text style={[styles.note, { color: p.warnInk }]}>{t(network.noteKey)}</Text>
              ) : null}

              {/* Takes the coin's position, so in rainbow mode the button
                  matches the picked tile. */}
              <ButtonRow centred style={{ alignSelf: "stretch" }}>
                <Button
                  label={copied ? t("common.copied") : t("common.copy")}
                  labelKey="common.copy"
                  tone="accent"
                  hue={picked}
                  confirm={copies}
                  onPress={() => {
                    try {
                      void engine.copy(network.address).then(() => {
                        setCopied(true);
                        setCopies((n) => n + 1);
                      });
                    } catch {
                      // No native module under `expo start`; the address stays
                      // selectable.
                    }
                  }}
                />
              </ButtonRow>
            </View>

            {/* The coin marks show in every label mode, since the grid is
                scanned by mark. */}
            <View
              style={styles.grid}
              accessibilityRole="radiogroup"
              accessibilityLabel={t("about.cryptoTitle")}
              onLayout={(e) => setTile(Math.floor((e.nativeEvent.layout.width - 3 * space.sm) / 4))}
            >
              {tile > 0 && CRYPTO_COINS.map((c, i) => {
                const on = c.id === coin.id;
                const chosen = selection(i);
                const lit = coinTile(c.id);
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${c.symbol}, ${c.name}`}
                    onPress={() => {
                      animateNext(motion);
                      setCoin(c);
                      // Always the new coin's first network, never a chain
                      // carried over from the previous coin.
                      setNetwork(c.networks[0]!);
                      setCopied(false);
                    }}
                    // A finger on a coin lights it in the coin's own colour;
                    // the picked coin is filled as every selection is.
                    style={({ pressed }) => [
                      styles.tile,
                      { width: tile, height: tile },
                      {
                        ...corners.control,
                        backgroundColor: pressed && lit ? lit.color : p.surface2,
                        ...(on ? chosen.fill : null),
                      },
                    ]}
                  >
                    {({ pressed }) => {
                      const ink = on ? chosen.ink : pressed ? lit?.ink : undefined;
                      const xml = coinMarkXml(c.id, scheme, ink);
                      return (
                        <>
                          {xml ? <SvgXml xml={xml} width={mark} height={mark} /> : null}
                          <Text
                            style={[styles.ticker, { color: ink ?? p.textSub }, on ? styles.chosen : null]}
                          >
                            {c.symbol}
                          </Text>
                        </>
                      );
                    }}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <ButtonRow foot style={styles.footer}>
            <Button label={t("common.close")} labelKey="common.close" onPress={onClose} />
          </ButtonRow>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * A QR code, black on white in every theme: many scanners cannot read an
 * inverted code.
 */
export function QR({ value, size }: { value: string; size: number }) {
  const { path, extent } = useMemo(() => buildQR(value), [value]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${extent} ${extent}`}>
      <Rect width={extent} height={extent} fill="#ffffff" />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}

/** The largest the QR code grows, which the window's widest card still holds. */
const QR_MAX = 260;

/** GlimStone's sizes for the band on a phone, and the screen height under which it goes. */
const LEAD = 104;
const LEAD_MARK = 52;
const SHORT = 480;

// The donation window keeps its own two small sizes outside the type scale, so
// a change to the scale leaves it as it is.
const CAPTION = 11;
const DENSE = 12;

const styles = StyleSheet.create({
  ground: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: space.lg,
  },
  card: { width: "100%", maxWidth: 420, maxHeight: "100%", overflow: "hidden" },
  lead: { height: LEAD, alignItems: "center", justifyContent: "center" },
  titleRow: { paddingHorizontal: space.lg, paddingTop: space.lg },
  title: { alignSelf: "flex-start", paddingHorizontal: space.md, paddingVertical: 3 },
  titleText: { fontSize: CAPTION, fontWeight: "500", textTransform: "uppercase", letterSpacing: 1.2 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { padding: space.lg, gap: space.md },
  chosen: { fontWeight: "600" },

  answer: { padding: space.lg, gap: space.md, alignItems: "center" },
  address: {
    fontFamily: "monospace",
    fontSize: DENSE,
    textAlign: "center",
    width: "100%",
  },
  chains: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm },
  chain: { paddingHorizontal: space.md, paddingVertical: 6 },
  chainText: { fontSize: DENSE, fontWeight: "500" },
  note: { fontSize: DENSE, textAlign: "center" },

  // Four across at any width, each as tall as it is wide. The tiles wait for
  // the grid's width and take their side from it: a percentage basis set on
  // the first render stays in force on Android even after a fixed width or
  // basis replaces it.
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tile: {
    minHeight: TOUCH + 8,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    paddingVertical: space.xs,
  },
  ticker: { fontSize: CAPTION, fontWeight: "500" },

  footer: { padding: space.lg, paddingTop: 0 },
});
