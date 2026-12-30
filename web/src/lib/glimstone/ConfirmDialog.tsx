// The styled confirmation dialog that replaces window.confirm(): an anchored
// header, a scrolling message and a footer with Cancel and Confirm. A backdrop
// click, the header close button and Cancel all call onCancel.
//
// The component holds no state and never touches `document`, so a test can call
// it with props and no DOM. The companion hook useConfirm owns the queue, the
// promise, the portal, Escape, the focus trap and returning focus on close,
// because Escape and the trap must work after focus has left this subtree.
// `ref` (a plain prop in React 19) is the card the hook traps focus in.
import type { ReactNode, Ref } from "react";
import { leaveBehind, splitQuestion, watchButtonRowFit, type ConfirmAsk, type WindowSize } from "@glimstone/core";
import { ConfirmButton } from "@glimstone/react/ConfirmButton";
import { Badge } from "./Badge.tsx";
import { Button } from "./Button.tsx";
import { IconCancel, IconClose } from "./glyphs.tsx";
import { WindowLead } from "./WindowLead.tsx";

export interface ConfirmDialogProps {
  /** A generic title such as "Confirm"; the call site's own text is `message`. */
  title: string;
  /** The question or explanation, also the dialog's accessible description. */
  message: string;
  /** What is about to happen, drawn on a band. The question then leads under it in place of the title, and what follows it is the quieter line. */
  picture?: ReactNode;
  confirmLabel: string;
  /** Translation key behind `confirmLabel`, so the confirm button can pick
   *  a glyph. Optional: a caller passing a composed or data label has none. */
  confirmLabelKey?: string;
  cancelLabel: string;
  /** A control the confirming action needs an answer to, such as "also remove
   *  X?", shown under the message so the question is asked in one window.
   *  A switch or two, or the files it is about in a window of `size` large. */
  extra?: ReactNode;
  /** Glyph for the confirm button. The action changes per call site, so no
   *  fixed key can name it; without one the button beside a glyphed Cancel
   *  looks unfinished. */
  confirmGlyph?: ReactNode;
  /** Accessible name for the header close button, separate from cancelLabel so
   *  the two controls are not announced alike. Leave it out and the button is
   *  not drawn, since a corner close beside Cancel reads as a second choice. */
  closeLabel?: string;
  /** Makes Confirm ask once more before it answers, as a ConfirmButton does. */
  confirmAsk?: ConfirmAsk;
  /** How wide the card is: `small` (400px) for a question, `large` (720px) for one with a list under it. A picture sets the width of its own. */
  size?: WindowSize;
  /** While what was confirmed runs: Confirm shows the busy ring and Cancel waits. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** The dialog card's root DOM node, for useConfirm.tsx's focus trap. */
  ref?: Ref<HTMLDivElement>;
}
export function ConfirmDialog({
  title,
  message,
  picture,
  confirmLabel,
  confirmLabelKey,
  confirmGlyph,
  extra,
  cancelLabel,
  closeLabel,
  confirmAsk,
  size = "small",
  busy,
  onConfirm,
  onCancel,
  ref,
}: ConfirmDialogProps) {
  const { question, detail } = splitQuestion(message);
  return (
    <div
      ref={leaveBehind}
      className="glim-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        data-glim="ConfirmDialog"
        data-glim-title={title}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirmdialog-title"
        aria-describedby={picture && !detail ? undefined : "confirmdialog-message"}
        className={`glim-modal-card ${picture ? "glim-window glim-window--picture" : `glim-window--${size}`}`}
      >
        {picture ? (
          <>
            <WindowLead id="confirmdialog-title" subId="confirmdialog-message" picture={picture} title={question} sub={detail} />
            {extra !== undefined && <div className="glim-modal-body glim-window-body">{extra}</div>}
          </>
        ) : (
          <>
            <div className="glim-modal-head">
              {/* Rule 15: the title is a heading badge. It straddles the card's top
                  edge against the `relative` outer box, which does not scroll and
                  so does not clip it. */}
              <h2 id="confirmdialog-title" className="glim-modal-title">
                <Badge tone="heading" size="heading" wrap>{title}</Badge>
              </h2>
              {/* A Button, so the close control follows the label mode. */}
              {closeLabel !== undefined && (
                <Button
                  label={closeLabel}
                  labelKey="common.close"
                  glyph={<IconClose />}
                  tone="neutral"
                  onClick={onCancel}
                  className="glim-modal-close"
                />
              )}
            </div>

            <div className="glim-modal-body">
              <div id="confirmdialog-message">
                <p className="glim-modal-question">{question}</p>
                {detail && <p className="glim-modal-text">{detail}</p>}
              </div>
              {extra !== undefined && <div className="glim-modal-extra">{extra}</div>}
            </div>
          </>
        )}

        <div className="glim-modal-foot">
          <div ref={watchButtonRowFit} className="glim-window-actions">
            <Button
              label={cancelLabel}
              labelKey="common.cancel"
              glyph={<IconCancel />}
              tone="neutral"
              autoFocus
              disabled={busy}
              onClick={onCancel}
            />
            {confirmAsk ? (
              <ConfirmButton
                label={confirmLabel}
                labelKey={confirmLabelKey ?? null}
                glyph={confirmGlyph}
                tone="accent"
                verb={confirmAsk.verb}
                question={confirmAsk.question}
                text={confirmAsk.text}
                onArm={confirmAsk.onArm}
                busy={busy}
                onConfirm={onConfirm}
              />
            ) : (
              <Button
                label={confirmLabel}
                // `null` means no key: the action being confirmed has no fixed one.
                labelKey={confirmLabelKey ?? null}
                glyph={confirmGlyph}
                // Not red ("Destructive and confirmable actions"): the dialog's
                // sentence is the warning, and neither button is recommended.
                tone="neutral"
                busy={busy}
                onClick={onConfirm}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
