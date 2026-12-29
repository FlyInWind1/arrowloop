// The window for PayPal: how often and how much in the house's own controls,
// then PayPal's two buttons. The PayPal button opens PayPal's login popup; the
// card button opens a card form inside this window, for somebody without a
// PayPal account.
//
// PayPal draws its buttons itself and allows no more than a colour, a radius
// and a height, so the window keeps them apart from the house controls above
// them. Like the other give windows it holds no state: the app owns the
// selection, Escape and the portal, and passes its own horizontal selector in.
import { useLayoutEffect, useRef, type ReactNode, type Ref, type RefObject } from "react";
import type { GiveFrequency } from "../paypal.ts";
import { PAYPAL_LOGO_SVG } from "@glimstone/core/appMarks";
import { Button } from "./Button.tsx";
import { IconClose } from "./glyphs.tsx";
import { BrandMark } from "./ReadmeButton.tsx";
import { WindowLead } from "./WindowLead.tsx";

export interface PaypalSelectorProps {
  labelledBy: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}

export interface PaypalDialogProps {
  text: {
    title: string;
    /** The app's appeal, the same in every giving window. */
    appeal: string;
    /** One sentence: the payment happens at PayPal, by account or by card. */
    intro: string;
    frequencyLabel: string;
    frequencies: Record<GiveFrequency, string>;
    amountLabel: string;
    /** The free amount's segment, and the name of the field it opens. */
    otherAmount: string;
    loading: string;
    thanks: string;
    failed: string;
    closeLabel: string;
  };
  frequency: GiveFrequency;
  onFrequency: (frequency: GiveFrequency) => void;
  /** The preset amounts, as whole numbers in the currency. */
  amounts: string[];
  currencySymbol: string;
  /** The picked preset, or null while the free amount is in use. */
  preset: string | null;
  onPreset: (amount: string | null) => void;
  typed: string;
  /** Whether `typed` parses as an amount PayPal accepts. */
  typedValid: boolean;
  onTyped: (text: string) => void;
  /** The app's own horizontal selector. */
  renderSelector: (props: PaypalSelectorProps) => ReactNode;
  /** From usePaypalButtons. */
  buttonsRef: RefObject<HTMLDivElement | null>;
  status: "idle" | "done" | "failed";
  onClose: () => void;
  /** The window's own card, for the app's Escape handling and focus trap. */
  ref?: Ref<HTMLDivElement>;
}

const OTHER = "other";

/**
 * The field for a free amount, laid over its picked segment. A segment is a
 * button and cannot hold a field itself. Where the selector is short of room
 * and turns into a dropdown there is no segment, and the field stands below.
 */
function FreeAmount({
  label,
  currencySymbol,
  typed,
  valid,
  onTyped,
}: {
  label: string;
  currencySymbol: string;
  typed: string;
  valid: boolean;
  onTyped: (text: string) => void;
}) {
  const box = useRef<HTMLLabelElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const over = box.current!;
    const row = over.parentElement!;
    const segment = row.querySelector(`[data-sel-id="${OTHER}"]`)!;
    const place = () => {
      const s = segment.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const placed = s.width > 0;
      over.toggleAttribute("data-placed", placed);
      over.style.translate = placed ? `${s.left - r.left}px ${s.top - r.top}px` : "";
      over.style.width = placed ? `${s.width}px` : "";
      over.style.height = placed ? `${s.height}px` : "";
      over.style.setProperty("--accent-contrast", getComputedStyle(segment).getPropertyValue("--accent-contrast"));
    };
    place();
    const focus = () => field.current!.focus();
    focus();
    // A dropdown takes the focus back to its trigger once it has closed.
    if (!over.hasAttribute("data-placed")) row.addEventListener("focusin", focus, { once: true });
    const resize = new ResizeObserver(place);
    resize.observe(row);
    resize.observe(segment);
    return () => {
      row.removeEventListener("focusin", focus);
      resize.disconnect();
    };
  }, []);

  return (
    <label ref={box} className="glim-give-free text-body data-placed:text-meta">
      <span className="glim-give-free-value" data-typed={typed || "0"}>
        <input
          ref={field}
          type="text"
          inputMode="decimal"
          value={typed}
          placeholder="0"
          aria-label={label}
          aria-invalid={typed !== "" && !valid}
          onChange={(e) => onTyped(e.target.value)}
        />
      </span>
      <span aria-hidden="true">{currencySymbol}</span>
    </label>
  );
}

export function PaypalDialog({
  text,
  frequency,
  onFrequency,
  amounts,
  currencySymbol,
  preset,
  onPreset,
  typed,
  typedValid,
  onTyped,
  renderSelector,
  buttonsRef,
  status,
  onClose,
  ref,
}: PaypalDialogProps) {
  const frequencies: GiveFrequency[] = ["once", "month", "year"];
  return (
    <div
      className="glim-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-glim="PaypalDialog"
        data-glim-title={text.title}
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paypal-window-title"
        className="glim-modal-card glim-window glim-window--picture"
      >
        <WindowLead
          id="paypal-window-title"
          named
          picture={<span className="glim-window-logo glim-window-logo--wordmark glim-tile-paypal-own"><BrandMark svg={PAYPAL_LOGO_SVG} /></span>}
          title={text.title}
          sub={text.appeal}
          hint={text.intro}
        />

        <div className="glim-give-body glim-give-body--scroll">
          <div className="glim-give-group">
            <span id="paypal-frequency" className="glim-eyebrow">
              {text.frequencyLabel}
            </span>
            {renderSelector({
              labelledBy: "paypal-frequency",
              options: frequencies.map((f) => ({ value: f, label: text.frequencies[f] })),
              value: frequency,
              onChange: (v) => onFrequency(v as GiveFrequency),
            })}
          </div>

          <div className="glim-give-group">
            <span id="paypal-amount" className="glim-eyebrow">
              {text.amountLabel}
            </span>
            <div className="glim-give-amounts">
              {renderSelector({
                labelledBy: "paypal-amount",
                options: [
                  ...amounts.map((a) => ({ value: a, label: `${a} ${currencySymbol}` })),
                  { value: OTHER, label: text.otherAmount },
                ],
                value: preset ?? OTHER,
                onChange: (v) => onPreset(v === OTHER ? null : v),
              })}
              {preset === null && (
                <FreeAmount
                  label={text.otherAmount}
                  currencySymbol={currencySymbol}
                  typed={typed}
                  valid={typedValid}
                  onTyped={onTyped}
                />
              )}
            </div>
          </div>

          <div ref={buttonsRef} className="glim-give-wallet">
            <p className="glim-give-loading">{text.loading}</p>
          </div>

          {status === "done" && <p className="glim-give-status glim-give-status--ok">{text.thanks}</p>}
          {status === "failed" && <p className="glim-give-status glim-give-status--fail">{text.failed}</p>}
        </div>

        <div className="glim-modal-foot">
          <Button label={text.closeLabel} labelKey="common.close" glyph={<IconClose />} tone="neutral" onClick={onClose} />
        </div>
      </div>
    </div>
  );
}
