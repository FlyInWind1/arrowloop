import { useId, type ReactNode } from "react";
import { InfoBubble } from "./InfoBubble.tsx";

/**
 * A titled group inside a card or a window, filled with cards and lying on
 * the card without them. It takes the place of a fold-out, so nothing hides
 * behind a click.
 */
export function SubCard({
  title,
  hint,
  end,
  children,
}: {
  /** The group's name, a title above its content. */
  title?: string;
  /** One line on what the group does, drawn as an "(i)" beside the title. */
  hint?: string;
  /** What belongs to the whole group, such as a switch, at the end of the
   *  title's line. */
  end?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  return (
    <section data-glim="SubCard" data-glim-title={title} className={`glim-subcard${title ? " glim-subcard--titled" : ""}`} aria-labelledby={title ? titleId : undefined}>
      {(title || end) && (
        <div className="glim-subcard-head">
          {title && (
            <div className="glim-subcard-title">
              <h3 id={titleId}>{title}</h3>
              {hint && <InfoBubble tip={hint} />}
            </div>
          )}
          {end && <div className="glim-subcard-end">{end}</div>}
        </div>
      )}
      {children}
    </section>
  );
}
