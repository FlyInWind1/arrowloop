import { StyleSheet, View } from "react-native";
import { useT } from "../i18n";
import { OtherInstances, ThisInstance } from "../otherInstances";
import { SettingsBack } from "../settingsNav";
import { Empty, Page, Section } from "../ui";

/**
 * This instance and then the others of the group with their jobs, opened from
 * its settings tile and from the side bar once it is pinned.
 */
export function Instances() {
  const { t } = useT();
  return (
    <Page spread grow>
      <SettingsBack />
      <OtherInstances
        firstHue={0}
        lead={<ThisInstance hue={0} />}
        reading={(reason) => (
          <Section title={t("instances.title")} hue={1}>
            <Empty nested glyph="IconServer" title={t("history.working")} detail={reason || undefined} />
          </Section>
        )}
        empty={
          // Nothing else is paired, so the picture stands alone, centred in what the page leaves free.
          <View style={styles.alone}>
            <Empty nested art="instances" title={t("instances.none")} />
          </View>
        }
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  alone: { flex: 1, alignItems: "center", justifyContent: "center" },
});
