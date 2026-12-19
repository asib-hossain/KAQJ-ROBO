/**
 * Site-level constants and the product registry.
 *
 * D4 (email link for initial contact): the address below is the Owner's
 * public contact email from the GitHub profile. Replace it with a domain
 * email once the custom domain is set up (D6).
 */
export const CONTACT_EMAIL = "asib.contact.bd@gmail.com";

export type RobotId = "qubi" | "era";

export interface RobotModel {
  id: RobotId;
  name: string;
  /**
   * Confirmed display price (e.g. "৳ 24,500"). `null` = not announced by
   * the Owner: the UI shows a contact-for-price state instead. Never
   * invent a price, availability or delivery date.
   */
  price: string | null;
  /** Localized one-liner copy lives in i18n/dictionaries.ts → home.showcase.lines. */
}

/** D7: the product line is QUBI + ERA. Prices stay null until the Owner confirms them. */
export const ROBOTS: RobotModel[] = [
  { id: "qubi", name: "KAQJ QUBI", price: null },
  { id: "era", name: "KAQJ ERA", price: null },
];
