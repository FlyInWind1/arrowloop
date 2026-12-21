import type { Job } from "./api";
import { engine } from "./engine";
import { useT } from "./i18n";
import { Button } from "./ui";
import { unlockFor } from "./unlock";

/**
 * Unlock beside Run now on a job whose last run met a locked shared folder.
 * The app that locks it asks for its password, and once the folder is open
 * the job starts again by itself, see UnlockActivity.kt.
 */
export function UnlockButton({ job, glyphOnly, snug }: { job: Job; glyphOnly?: boolean; snug?: boolean }) {
  const { t } = useT();
  const unlock = unlockFor(job, engine.unlock);
  if (!unlock) return null;
  return (
    <Button
      label={t("jobs.unlock")}
      labelKey="jobs.unlock"
      glyph="IconUnlock"
      glyphOnly={glyphOnly}
      snug={snug}
      wide={false}
      onPress={() => void unlock()}
    />
  );
}
