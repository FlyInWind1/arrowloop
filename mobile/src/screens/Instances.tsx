import { useT } from "../i18n";
import { OtherInstances, ThisInstance } from "../otherInstances";
import { Empty, Page, Section } from "../ui";

/**
 * This instance and then the others of the group with their jobs, opened from
 * its settings tile and from More once it is pinned.
 */
export function Instances() {
  const { t } = useT();
  return (
    <Page spread>
      <OtherInstances
        firstHue={0}
        lead={<ThisInstance hue={0} />}
        reading={(reason) => (
          <Section title={t("instances.title")} hue={1}>
            <Empty nested glyph="IconServer" title={t("history.working")} detail={reason || undefined} />
          </Section>
        )}
        empty={
          <Section title={t("instances.title")} hue={1}>
            <Empty nested art="instances" title={t("instances.none")} />
          </Section>
        }
      />
    </Page>
  );
}
