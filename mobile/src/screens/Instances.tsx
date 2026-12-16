import { useT } from "../i18n";
import { OtherInstances } from "../otherInstances";
import { Empty, Page, Section } from "../ui";

/** The other instances of the group with their jobs, opened from its settings tile and from More once it is pinned. */
export function Instances() {
  const { t } = useT();
  return (
    <Page spread>
      <OtherInstances
        firstHue={0}
        reading={(reason) => (
          <Section title={t("nav.instances")} hue={0}>
            <Empty nested glyph="IconServer" title={t("history.working")} detail={reason || undefined} />
          </Section>
        )}
        empty={
          <Section title={t("nav.instances")} hue={0}>
            <Empty nested art="instances" title={t("instances.none")} />
          </Section>
        }
      />
    </Page>
  );
}
