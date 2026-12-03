/**
 * Rewards card rules and helpers that are safe in the browser (no database,
 * no Node APIs). rewards.ts is the server-only side.
 *
 * Rules (from the owner):
 * - Every approved visit = 1 stamp. 10 slots per card.
 * - The visit that fills slot 5 is 50% OFF a regular haircut; slot 10 is FREE.
 *   Then the card starts over (extra stamps carry over).
 * - Referral bonus stamps (+2) that land on slot 5 or 10 without a visit bank
 *   that reward; it is used at the next approved check-in.
 */

export const CARD_SLOTS = 10;
export const HALF_OFF_SLOT = 5;
export const FREE_SLOT = 10;
export const REFERRAL_BONUS_STAMPS = 2;
export const SHOP_TZ = "America/Chicago";

export type RewardKind = "NONE" | "HALF_OFF" | "FREE";

export type CardCounters = {
  stamps: number;
  halfOffBanked: number;
  freeBanked: number;
};

/**
 * Adds one visit stamp. The reward earned by this exact visit is used on it;
 * otherwise one banked reward (FREE first) is used. Returns the new counters
 * and the reward applied to this visit.
 */
export function applyVisit(c: CardCounters): CardCounters & { reward: RewardKind } {
  let { stamps, halfOffBanked, freeBanked } = c;
  stamps += 1;
  let reward: RewardKind = "NONE";
  if (stamps === HALF_OFF_SLOT) reward = "HALF_OFF";
  if (stamps >= FREE_SLOT) {
    reward = "FREE";
    stamps -= CARD_SLOTS;
  }
  if (reward === "NONE") {
    if (freeBanked > 0) {
      freeBanked -= 1;
      reward = "FREE";
    } else if (halfOffBanked > 0) {
      halfOffBanked -= 1;
      reward = "HALF_OFF";
    }
  }
  return { stamps, halfOffBanked, freeBanked, reward };
}

/** Adds bonus stamps (no visit): rewards passed along the way are banked. */
export function applyBonus(c: CardCounters, n: number): CardCounters & { banked: RewardKind[] } {
  let { stamps, halfOffBanked, freeBanked } = c;
  const banked: RewardKind[] = [];
  for (let i = 0; i < n; i++) {
    stamps += 1;
    if (stamps === HALF_OFF_SLOT) {
      halfOffBanked += 1;
      banked.push("HALF_OFF");
    }
    if (stamps >= FREE_SLOT) {
      freeBanked += 1;
      banked.push("FREE");
      stamps -= CARD_SLOTS;
    }
  }
  return { stamps, halfOffBanked, freeBanked, banked };
}

/** Last 10 digits of a phone number ("" when it has fewer than 7 digits). */
export function phoneKey(phone: string | null | undefined): string {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length < 7) return "";
  return digits.slice(-10);
}

/** YYYY-MM-DD of the given instant in the shop's timezone. */
export function shopDayKey(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** The reward the NEXT visit will get, if any (for "1 more visit to 50% OFF" hints). */
export function visitsUntilNextReward(stamps: number): { visits: number; reward: "HALF_OFF" | "FREE" } {
  if (stamps < HALF_OFF_SLOT) return { visits: HALF_OFF_SLOT - stamps, reward: "HALF_OFF" };
  return { visits: FREE_SLOT - stamps, reward: "FREE" };
}

/** Customers without an email (barber-created cards) get this placeholder domain. */
export const NO_EMAIL_DOMAIN = "no-email.invalid";
export function isPlaceholderEmail(email: string): boolean {
  return email.toLowerCase().endsWith("@" + NO_EMAIL_DOMAIN);
}
