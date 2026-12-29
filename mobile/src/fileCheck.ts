import { groupFindings, type Finding } from "../../web/src/lib/anomalies.ts";
import { damagedSaid, type FileCheck, type FileCheckReport } from "../../web/src/lib/fileCheck.ts";
import type { T } from "./i18n";

/** What a job's page says of its monthly check: how far one under way is, else how the last one went. */
export function checkLines(check: FileCheck | undefined, t: T, lang: string, when: (iso: string) => string): string[] {
  const count = (n: number) => new Intl.NumberFormat(lang).format(n);
  // Its files are still being listed while the total is zero.
  if (check?.going?.total) {
    const done = count(check.going.done);
    const total = count(check.going.total);
    return [check.going.running ? t("check.going", { done, total }) : t("check.waiting", { done, total })];
  }
  if (!check?.last) return [];
  const { finished, compared, unread, found } = check.last;
  return [
    t("check.last", { when: when(finished) }),
    t("check.compared", { count: count(compared + unread) }),
    ...(found > 0 ? [t("anomaly.short.damaged", { count: count(found) })] : []),
    ...(unread > 0 ? [t("check.unread", { count: count(unread) })] : []),
  ];
}

/** The files of a finding about damaged ones, each with what is wrong with it once the job's check has been read. */
export function damagedRows(
  paths: string[] | undefined,
  report: Pick<FileCheckReport, "findings"> | null,
  t: T,
  places: [string, string],
): { path: string; said?: string }[] {
  if (!report?.findings.length) return (paths ?? []).map((path) => ({ path }));
  return report.findings.map((f) => ({ path: f.path, said: damagedSaid(f, t, places) }));
}

/** The loudest open finding about a job. */
export function loudestOf(findings: Finding[], job: string): Finding | undefined {
  return groupFindings(findings.filter((f) => f.job === job))[0]?.findings[0];
}

/**
 * The finding a job's own page leads to. With the anomalies switched off no
 * navigation does, while the engine still lists what needs an answer.
 */
export function onItsJob(anomaliesOn: boolean | null, findings: Finding[], job: string): Finding | undefined {
  return anomaliesOn === false ? loudestOf(findings, job) : undefined;
}
