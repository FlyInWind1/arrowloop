import { COFFEE_WIDGET, PAYPAL } from "../../web/src/lib/donate.ts";

export type GiveBrand = "coffee" | "paypal";

/** What the web view last said about its page. */
export interface GiveState {
  state: "loading" | "ready" | "failed";
  /** Whether the page has one before it. */
  back: boolean;
}

export const givePage = (brand: GiveBrand) => (brand === "coffee" ? COFFEE_WIDGET : PAYPAL);

/** What the phone's back button does in the window. */
export const giveBack = ({ state, back }: GiveState) => (state !== "failed" && back ? "page" : "close");
