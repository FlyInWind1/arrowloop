import { useNavigation, useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { api, type Provider } from "../api";
import { useT, type TranslationKey } from "../i18n";
import type { AddGroup, Nav, MoreStack } from "../nav";
import { nameAndKind, providerHint, providerName } from "../../../web/src/lib/optionHint";
import { space } from "../theme";
import { brandTile, ProviderMark } from "../glyphs";
import { Caption, Empty, Page, ReadmeButton, ReadmeRow, Title, useTheme } from "../ui";

/** The screen's title for the kind of storage it offers. */
export function addTitle(group: AddGroup | undefined): TranslationKey {
  return group === "cloud"
    ? "targets.addCloud"
    : group === "storage"
      ? "targets.addBucket"
      : group === "protocol"
        ? "targets.addServer"
        : "targets.addStorage";
}

/**
 * Picks the kind of storage for a new target, as README buttons matching the
 * web app's. The engine lists only the providers compiled into this build.
 * Only protocols and the targets built on another one carry a hint, since
 * "SMB" or "Alias" does not say what it is.
 */
export function TargetPick() {
  const nav = useNavigation<Nav<MoreStack>>();
  const only = useRoute<RouteProp<MoreStack, "TargetPick">>().params?.group;
  const { t } = useT();
  const { p, scheme, accent, accentContrast } = useTheme();
  const [providers, setProviders] = useState<Provider[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.storage().then(
      (s) => setProviders(s.providers),
      (e: Error) => setError(e.message),
    );
  }, []);

  if (!providers) return <Empty title={t("history.working")} detail={error || undefined} />;

  const groups = [
    { title: t("targets.cloud"), kind: "cloud", items: providers.filter((x) => x.group === "cloud") },
    { title: t("targets.storage"), kind: "storage", items: providers.filter((x) => x.group === "storage") },
    { title: t("targets.connections"), kind: "protocol", items: providers.filter((x) => x.group === "protocol") },
    { title: t("targets.layered"), kind: "protocol", items: providers.filter((x) => x.group === "layered") },
  ].filter((g) => g.items.length > 0 && (!only || g.kind === only));

  const button = (provider: Provider) => {
    // A protocol wears one of the app's own glyphs and lights in the accent.
    const tile = brandTile(provider.mark) ?? { color: accent, ink: accentContrast };
    const { name, sub } = nameAndKind(providerName(provider, t));
    return (
      <ReadmeButton
        key={provider.id}
        label={name}
        sub={sub}
        tile={tile}
        roomy
        hint={provider.group === "protocol" || provider.group === "layered" ? providerHint(provider.id, t) : undefined}
        mark={(lit, ink) => (
          <ProviderMark
            name={provider.mark}
            width={MARK_W}
            height={MARK_H}
            color={lit ? ink : p.textSub}
            scheme={scheme}
            lit={lit ? { ink, cut: tile.color } : undefined}
          />
        )}
        onPress={() => nav.navigate("TargetEdit", { provider: provider.id })}
      />
    );
  };

  return (
    <Page>
      <View style={styles.sections}>
        {groups.map((g) => (
          <View key={g.title} style={styles.sections}>
            <Title>{g.title}</Title>
            <ReadmeRow>{g.items.map(button)}</ReadmeRow>
          </View>
        ))}
      </View>
      {error ? <Caption>{error}</Caption> : null}
    </Page>
  );
}

// The mark box of the roomy picker tile.
const MARK_W = 48;
const MARK_H = 40;

const styles = StyleSheet.create({
  sections: { gap: space.md },
});
