import { useCallback, useEffect, useState } from "react";

import { errorText } from "../../web/src/lib/errorText";
import { api, type WaitingBackup } from "./api";
import { Field } from "./fields";
import { useT } from "./i18n";
import { Notice } from "./notice";
import { Body, Button, Sheet, useConfirmWindow } from "./ui";
import { useReadAgain } from "./useEngine";

/**
 * A backup another app handed back that this phone cannot open by itself. Its
 * button asks for the password it was made with and puts it back, closing the
 * notice throws it away here.
 */
export function WaitingBackupNotice({ onRestored }: { onRestored: () => void }) {
  const { t } = useT();
  const confirm = useConfirmWindow();
  const [waiting, setWaiting] = useState<WaitingBackup | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [refusal, setRefusal] = useState("");
  const [busy, setBusy] = useState(false);

  const read = useCallback(() => {
    api.waitingBackup().then(setWaiting, () => setWaiting(null));
  }, []);
  useEffect(read, [read]);
  useReadAgain(read, false);

  const ask = (why = "") => {
    setPassword("");
    setRefusal(why);
    setAsking(true);
  };

  const restore = async () => {
    setAsking(false);
    setBusy(true);
    try {
      await api.restoreWaiting(password);
      setWaiting(null);
      onRestored();
    } catch (e) {
      // Nothing was replaced, so the sheet comes back for another try.
      ask(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  if (!waiting) return null;
  return (
    <>
      <Notice
        id="waiting-backup"
        onClose={() => {
          api.dropWaiting().then(() => setWaiting(null), read);
        }}
        action={
          <Button
            label={t("welcome.restore")}
            labelKey="welcome.restore"
            busy={busy}
            onPress={() =>
              confirm.ask({
                title: t("welcome.restore"),
                message: t("backup.waitingConfirm", { app: waiting.app }),
                confirmLabel: t("welcome.restore"),
                confirmLabelKey: "welcome.restore",
                verb: "overwrite",
                onConfirm: () => ask(),
              })
            }
          />
        }
      >
        {t("backup.waiting", { app: waiting.app })}
      </Notice>
      {confirm.window}
      <Sheet
        open={asking}
        title={t("welcome.restore")}
        centred
        onClose={() => setAsking(false)}
        foot={<Button label={t("welcome.restore")} labelKey="welcome.restore" onPress={() => void restore()} />}
      >
        <Body>{t("backup.locked")}</Body>
        <Field
          label={t("backup.password")}
          value={password}
          secret
          onChange={(next) => {
            setPassword(next);
            setRefusal("");
          }}
          error={refusal || undefined}
        />
      </Sheet>
    </>
  );
}
