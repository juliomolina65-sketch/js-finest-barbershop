/**
 * Rewards card — SERVER ONLY (database, email, push). Never import this from a
 * "use client" file; browser-safe rules live in rewards-shared.ts.
 *
 * Security notes: the card token is the only key to a card, so it is never
 * logged and never shown to someone who merely typed an existing email/phone
 * (they get the link by email instead).
 */
import { randomBytes, randomInt } from "node:crypto";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { Prisma, type RewardCard, type Customer } from "@prisma/client";
import { prisma } from "./db";
import { sendEmail, bookingEmailHtml } from "./email";
import { sendPushToBarbers } from "./push";
import type { Locale } from "./i18n";
import {
  applyBonus,
  applyVisit,
  isPlaceholderEmail,
  NO_EMAIL_DOMAIN,
  phoneKey,
  REFERRAL_BONUS_STAMPS,
  shopDayKey,
  type RewardKind,
} from "./rewards-shared";

const SITE_URL = (process.env.SITE_URL || "https://www.js-finestbarbershop.com").replace(/\/$/, "");
/** A pending check-in older than this is treated as abandoned. */
const PENDING_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CHECKIN_REQUESTS_PER_DAY = 6;
const EMAIL_RESEND_GAP_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------- tokens/urls

export function newCardToken(): string {
  return randomBytes(24).toString("base64url"); // 32 chars
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
function newReferralCode(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

export function looksLikeToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{24,64}$/.test(token);
}

export function normalizeReferralCode(code: unknown): string | null {
  if (typeof code !== "string") return null;
  const c = code.trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(c) ? c : null;
}

/**
 * Origin used in card links. Production always uses the canonical SITE_URL
 * (never the request Host header, which a visitor controls and could use to
 * get a victim's private link emailed pointing at another site). Local dev uses
 * the request host so links work on localhost.
 */
export async function siteOrigin(): Promise<string> {
  if (process.env.NODE_ENV === "production") return SITE_URL;
  const h = await headers();
  const host = h.get("host");
  if (!host) return SITE_URL;
  const proto = h.get("x-forwarded-proto") || "http";
  return `${proto}://${host}`;
}

export async function cardUrl(token: string): Promise<string> {
  return `${await siteOrigin()}/card/${token}`;
}

export async function inviteUrl(code: string): Promise<string> {
  return `${await siteOrigin()}/rewards?ref=${encodeURIComponent(code)}`;
}

/** QR code as an inline SVG string (black on white, scannable by any camera). */
export async function qrSvg(text: string): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    margin: 2,
    errorCorrectionLevel: "M",
    color: { dark: "#000000", light: "#ffffff" },
  });
}

// ---------------------------------------------------------------- rate limit

const hits = new Map<string, number[]>();
/** Tiny in-memory limiter: true when `key` has used up `max` hits in `windowMs`. */
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return true;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  }
  return false;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

// ---------------------------------------------------------------- cards

export type CardWithCustomer = RewardCard & { customer: Customer };

export async function findCardByToken(token: unknown): Promise<CardWithCustomer | null> {
  if (!looksLikeToken(token)) return null;
  return prisma.rewardCard.findUnique({ where: { token }, include: { customer: true } });
}

async function createCardRow(
  customerId: string,
  phone: string | null | undefined,
  referredById: string | null
): Promise<{ card: CardWithCustomer; created: boolean }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const card = await prisma.rewardCard.create({
        data: {
          customerId,
          token: newCardToken(),
          referralCode: newReferralCode(),
          phoneKey: phoneKey(phone) || null,
          referredById,
        },
        include: { customer: true },
      });
      return { card, created: true };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const target = String((err.meta as { target?: unknown })?.target ?? "");
        // Someone created this customer's card at the same moment: use it.
        if (target.includes("customerId")) {
          const existing = await prisma.rewardCard.findUnique({ where: { customerId }, include: { customer: true } });
          if (existing) return { card: existing, created: false };
        }
        continue; // token/code collision: try new random values
      }
      throw err;
    }
  }
  throw new Error("Could not create a rewards card");
}

/** Referrer card for a code, unless it belongs to the same person (email/phone). */
async function validReferrer(
  refCode: string | null | undefined,
  self: { email?: string | null; phone?: string | null; cardId?: string }
): Promise<RewardCard | null> {
  const code = normalizeReferralCode(refCode);
  if (!code) return null;
  const ref = await prisma.rewardCard.findUnique({ where: { referralCode: code }, include: { customer: true } });
  if (!ref) return null;
  if (self.cardId && ref.id === self.cardId) return null;
  const email = self.email?.trim().toLowerCase();
  if (email && !isPlaceholderEmail(email) && ref.customer.email.toLowerCase() === email) return null;
  const pk = phoneKey(self.phone);
  if (pk && (ref.phoneKey === pk || phoneKey(ref.customer.phone) === pk)) return null;
  return ref;
}

/**
 * Attaches a referrer to a card that doesn't have one yet and hasn't had a
 * visit (a customer can be referred only once; no self-referral).
 */
export async function maybeSetReferrer(card: CardWithCustomer, refCode: string | null | undefined): Promise<void> {
  if (card.referredById || card.lifetimeVisits > 0 || !refCode) return;
  const ref = await validReferrer(refCode, { email: card.customer.email, phone: card.customer.phone, cardId: card.id });
  if (!ref) return;
  // Don't allow loops (A refers B, B refers A).
  if (ref.referredById === card.id) return;
  await prisma.rewardCard.updateMany({
    where: { id: card.id, referredById: null, lifetimeVisits: 0 },
    data: { referredById: ref.id },
  });
}

/** Card for an existing customer, created if missing. */
export async function getOrCreateCardForCustomer(
  customer: Customer,
  refCode?: string | null
): Promise<{ card: CardWithCustomer; created: boolean }> {
  const existing = await prisma.rewardCard.findUnique({ where: { customerId: customer.id }, include: { customer: true } });
  if (existing) {
    if (refCode) await maybeSetReferrer(existing, refCode);
    return { card: existing, created: false };
  }
  const ref = await validReferrer(refCode, { email: customer.email, phone: customer.phone });
  return createCardRow(customer.id, customer.phone, ref?.id ?? null);
}

async function findCardByPhone(phone: string | null | undefined): Promise<CardWithCustomer | null> {
  const pk = phoneKey(phone);
  if (!pk) return null;
  return prisma.rewardCard.findFirst({ where: { phoneKey: pk }, include: { customer: true }, orderBy: { createdAt: "asc" } });
}

export type FindOrCreateResult =
  | { kind: "created"; card: CardWithCustomer }
  | { kind: "existing"; card: CardWithCustomer };

/**
 * Finds or creates the customer + card for a name / email / phone.
 * "existing" means a card was already there for that email or phone.
 */
export async function findOrCreateCard(input: {
  name: string;
  email?: string | null;
  phone?: string | null;
  refCode?: string | null;
}): Promise<FindOrCreateResult> {
  const name = input.name.trim().slice(0, 80);
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim().slice(0, 30) || null;

  // 1) By email (reuses customers who booked online).
  if (email) {
    const customer = await prisma.customer.findUnique({ where: { email } });
    if (customer) {
      const existing = await prisma.rewardCard.findUnique({ where: { customerId: customer.id }, include: { customer: true } });
      if (existing) return { kind: "existing", card: existing };
      // No card for this email, but maybe one for the phone.
      const byPhone = await findCardByPhone(phone || customer.phone);
      if (byPhone) return adoptPhoneCard(byPhone, customer);
      if (phone && !customer.phone) {
        await prisma.customer.update({ where: { id: customer.id }, data: { phone } });
        customer.phone = phone;
      }
      const { card } = await getOrCreateCardForCustomer(customer, input.refCode);
      return { kind: "created", card };
    }
  }

  // 2) By phone.
  const byPhone = await findCardByPhone(phone);
  if (byPhone) return { kind: "existing", card: byPhone };

  // 3) Brand new customer. No email (barber-made card): placeholder address.
  const customerEmail = email || `phone-${phoneKey(phone) || randomBytes(6).toString("hex")}-${randomBytes(3).toString("hex")}@${NO_EMAIL_DOMAIN}`;
  let customer: Customer;
  try {
    customer = await prisma.customer.create({ data: { email: customerEmail, name, phone } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const again = await prisma.customer.findUnique({ where: { email: customerEmail } });
      if (!again) throw err;
      customer = again;
    } else throw err;
  }
  const { card, created } = await getOrCreateCardForCustomer(customer, input.refCode);
  return { kind: created ? "created" : "existing", card };
}

/**
 * A card made at the shop with only a phone (placeholder email) moves to the
 * real customer record once we learn their email; a phone card that already
 * belongs to another real email stays where it is.
 */
async function adoptPhoneCard(byPhone: CardWithCustomer, customer: Customer): Promise<FindOrCreateResult> {
  if (byPhone.customerId === customer.id) return { kind: "existing", card: byPhone };
  // Only when this customer's own saved phone is that number (not just typed now).
  if (isPlaceholderEmail(byPhone.customer.email) && phoneKey(customer.phone) === byPhone.phoneKey) {
    const moved = await prisma.rewardCard.update({
      where: { id: byPhone.id },
      data: { customerId: customer.id },
      include: { customer: true },
    });
    return { kind: "existing", card: moved };
  }
  return { kind: "existing", card: byPhone };
}

/**
 * Emails the private card link to the card's customer. Skips placeholder
 * addresses and throttles repeats. Never throws.
 */
export async function emailCardLink(
  card: CardWithCustomer,
  locale: Locale,
  opts: { force?: boolean; minGapMs?: number } = {}
): Promise<boolean> {
  try {
    const to = card.customer.email;
    if (!to || isPlaceholderEmail(to)) return false;
    const gap = opts.minGapMs ?? EMAIL_RESEND_GAP_MS;
    if (!opts.force && card.linkEmailedAt && Date.now() - card.linkEmailedAt.getTime() < gap) {
      return true; // just sent; don't spam
    }
    const url = await cardUrl(card.token);
    const es = locale === "es";
    const first = card.customer.name.split(/\s+/)[0] || card.customer.name;
    const subject = es ? "Tu tarjeta de recompensas de J's Finest" : "Your J's Finest rewards card";
    const heading = es ? `${first}, aquí está tu tarjeta` : `${first}, here's your rewards card`;
    const note = es
      ? "Guarda este correo: este enlace es tu tarjeta privada (no lo compartas). Cada corte = 1 sello. Tu 5.º corte es 50% de descuento y el 10.º es GRATIS. Ábrelo en la barbería y toca CHECK IN."
      : "Save this email: this link is your private card (don't share it). Every cut = 1 stamp. Your 5th cut is 50% OFF and your 10th is FREE. Open it at the shop and tap CHECK IN.";
    const rows: [string, string][] = [
      [es ? "Sellos" : "Stamps", `${card.stamps} / 10`],
      [es ? "Código de invitación" : "Invite code", card.referralCode],
    ];
    const text = `${heading}\n\n${note}\n\n${url}\n`;
    const ok = await sendEmail(
      to,
      subject,
      text,
      bookingEmailHtml({ heading, rows, note, buttonText: es ? "ABRIR MI TARJETA" : "OPEN MY CARD", buttonUrl: url })
    );
    if (ok) await prisma.rewardCard.update({ where: { id: card.id }, data: { linkEmailedAt: new Date() } });
    return ok;
  } catch (err) {
    console.error("[rewards] emailCardLink failed:", (err as Error)?.message ?? err);
    return false;
  }
}

// ---------------------------------------------------------------- check-ins

export type VisitResult =
  | {
      ok: true;
      checkInId: string;
      reward: RewardKind;
      stamps: number;
      lifetimeVisits: number;
      halfOffBanked: number;
      freeBanked: number;
      customerName: string;
      referrerCredited: boolean;
    }
  | { ok: false; error: "ALREADY_TODAY" | "NOT_PENDING" | "NOT_FOUND" };

/**
 * Records an approved visit: approves `pendingId` (when given) or creates a
 * new approved check-in. Adds the stamp, applies the reward, and credits the
 * referrer +2 on this card's first visit. One approved visit per shop day.
 */
export async function recordVisit(opts: {
  cardId: string;
  barberId: string;
  source: "CUSTOMER" | "BARBER" | "SCAN";
  pendingId?: string;
}): Promise<VisitResult> {
  const dayKey = shopDayKey();
  try {
    return await prisma.$transaction(async (tx) => {
      const card = await tx.rewardCard.findUnique({ where: { id: opts.cardId }, include: { customer: true } });
      if (!card) return { ok: false, error: "NOT_FOUND" } as const;

      const already = await tx.checkIn.findFirst({ where: { cardId: card.id, status: "APPROVED", dayKey } });
      if (already) return { ok: false, error: "ALREADY_TODAY" } as const;

      const next = applyVisit(card);
      const now = new Date();
      let checkInId: string;
      if (opts.pendingId) {
        const res = await tx.checkIn.updateMany({
          where: { id: opts.pendingId, cardId: card.id, status: "PENDING" },
          data: {
            status: "APPROVED",
            barberId: opts.barberId,
            stampsAdded: 1,
            reward: next.reward,
            dayKey,
            decidedAt: now,
          },
        });
        if (res.count === 0) return { ok: false, error: "NOT_PENDING" } as const;
        checkInId = opts.pendingId;
      } else {
        const row = await tx.checkIn.create({
          data: {
            cardId: card.id,
            barberId: opts.barberId,
            status: "APPROVED",
            stampsAdded: 1,
            reward: next.reward,
            source: opts.source,
            dayKey,
            decidedAt: now,
          },
        });
        checkInId = row.id;
      }
      // Any other open request from this card is settled by this visit.
      await tx.checkIn.updateMany({
        where: { cardId: card.id, status: "PENDING", id: { not: checkInId } },
        data: { status: "CANCELLED", decidedAt: now },
      });

      const firstVisit = card.lifetimeVisits === 0;
      let referrerCredited = false;
      await tx.rewardCard.update({
        where: { id: card.id },
        data: {
          stamps: next.stamps,
          halfOffBanked: next.halfOffBanked,
          freeBanked: next.freeBanked,
          lifetimeVisits: { increment: 1 },
          ...(card.referredById && !card.referralCredited ? { referralCredited: true } : {}),
        },
      });

      // Referral: the friend actually came in, so the referrer gets +2.
      if (card.referredById && !card.referralCredited && firstVisit) {
        const referrer = await tx.rewardCard.findUnique({ where: { id: card.referredById } });
        if (referrer) {
          const bonus = applyBonus(referrer, REFERRAL_BONUS_STAMPS);
          await tx.rewardCard.update({
            where: { id: referrer.id },
            data: {
              stamps: bonus.stamps,
              halfOffBanked: bonus.halfOffBanked,
              freeBanked: bonus.freeBanked,
              lifetimeBonus: { increment: REFERRAL_BONUS_STAMPS },
            },
          });
          await tx.checkIn.create({
            data: {
              cardId: referrer.id,
              status: "APPROVED",
              stampsAdded: REFERRAL_BONUS_STAMPS,
              source: "REFERRAL",
              note: (card.customer.name.split(/\s+/)[0] || "").slice(0, 40) || null,
              decidedAt: now,
            },
          });
          referrerCredited = true;
        }
      }

      return {
        ok: true,
        checkInId,
        reward: next.reward,
        stamps: next.stamps,
        lifetimeVisits: card.lifetimeVisits + 1,
        halfOffBanked: next.halfOffBanked,
        freeBanked: next.freeBanked,
        customerName: card.customer.name,
        referrerCredited,
      } as const;
    });
  } catch (err) {
    // The (cardId, dayKey) unique index caught a same-day double approval.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return { ok: false, error: "ALREADY_TODAY" };
    }
    throw err;
  }
}

export async function approvedToday(cardId: string): Promise<boolean> {
  const row = await prisma.checkIn.findFirst({
    where: { cardId, status: "APPROVED", dayKey: shopDayKey() },
    select: { id: true },
  });
  return Boolean(row);
}

export type RequestCheckInResult =
  | { ok: true; checkInId: string }
  | { ok: false; error: "NOT_FOUND" | "BAD_BARBER" | "ALREADY_TODAY" | "TOO_MANY" };

/** Customer taps CHECK IN on their card: creates a PENDING check-in and pings the barber. */
export async function requestCheckIn(card: CardWithCustomer, barberId: string): Promise<RequestCheckInResult> {
  const barber = await prisma.barber.findFirst({
    where: { id: barberId, isActive: true, takesAppointments: true },
    select: { id: true },
  });
  if (!barber) return { ok: false, error: "BAD_BARBER" };
  if (await approvedToday(card.id)) return { ok: false, error: "ALREADY_TODAY" };

  const now = Date.now();
  // Abandoned requests expire.
  await prisma.checkIn.updateMany({
    where: { cardId: card.id, status: "PENDING", createdAt: { lt: new Date(now - PENDING_TTL_MS) } },
    data: { status: "CANCELLED", decidedAt: new Date() },
  });
  const open = await prisma.checkIn.findFirst({ where: { cardId: card.id, status: "PENDING" } });
  if (open) {
    if (open.barberId !== barber.id) {
      await prisma.checkIn.update({ where: { id: open.id }, data: { barberId: barber.id } });
      await notifyBarberOfCheckIn(barber.id, card.customer.name);
    }
    return { ok: true, checkInId: open.id };
  }
  const recent = await prisma.checkIn.count({
    where: { cardId: card.id, source: "CUSTOMER", createdAt: { gt: new Date(now - 24 * 60 * 60 * 1000) } },
  });
  if (recent >= MAX_CHECKIN_REQUESTS_PER_DAY) return { ok: false, error: "TOO_MANY" };

  const row = await prisma.checkIn.create({
    data: { cardId: card.id, barberId: barber.id, status: "PENDING", source: "CUSTOMER" },
  });
  await notifyBarberOfCheckIn(barber.id, card.customer.name);
  return { ok: true, checkInId: row.id };
}

async function notifyBarberOfCheckIn(barberId: string, customerName: string) {
  await sendPushToBarbers([barberId], {
    title: `✂️ ${customerName} is checking in`,
    body: "Tap to approve their rewards stamp.",
    url: "/dashboard/rewards",
    tag: "rewards-checkin",
  });
}

/** Barbers who can be picked at check-in, plus today's appointment barber if any. */
export async function checkInBarberChoices(customerId: string) {
  const barbers = await prisma.barber.findMany({
    where: { isActive: true, takesAppointments: true },
    select: { id: true, name: true },
    orderBy: [{ isOwner: "desc" }, { name: "asc" }],
  });
  const today = shopDayKey();
  const now = Date.now();
  const appts = await prisma.appointment.findMany({
    where: {
      customerId,
      claimedById: { not: null },
      status: { in: ["CONFIRMED", "COMPLETED"] },
      startAt: { gte: new Date(now - 18 * 3600_000), lte: new Date(now + 18 * 3600_000) },
    },
    select: { claimedById: true, startAt: true },
    orderBy: { startAt: "asc" },
  });
  const todays = appts.find((a) => shopDayKey(a.startAt) === today);
  return { barbers, preselectId: todays?.claimedById ?? null };
}

/** What the card page polls: counters + the latest check-in worth showing. */
export async function cardSnapshot(card: RewardCard) {
  const [latest, history, doneToday] = await Promise.all([
    prisma.checkIn.findFirst({
      where: { cardId: card.id, source: { not: "REFERRAL" }, status: { in: ["PENDING", "APPROVED", "REJECTED"] } },
      orderBy: { createdAt: "desc" },
      include: { barber: { select: { name: true } } },
    }),
    prisma.checkIn.findMany({
      where: { cardId: card.id, status: "APPROVED" },
      orderBy: { decidedAt: "desc" },
      take: 8,
      include: { barber: { select: { name: true } } },
    }),
    approvedToday(card.id),
  ]);
  const pendingFresh =
    latest && latest.status === "PENDING" && Date.now() - latest.createdAt.getTime() < PENDING_TTL_MS;
  return {
    stamps: card.stamps,
    lifetimeVisits: card.lifetimeVisits,
    lifetimeBonus: card.lifetimeBonus,
    halfOffBanked: card.halfOffBanked,
    freeBanked: card.freeBanked,
    approvedToday: doneToday,
    latest:
      latest && (pendingFresh || latest.status !== "PENDING")
        ? {
            id: latest.id,
            status: latest.status as "PENDING" | "APPROVED" | "REJECTED",
            reward: latest.reward as RewardKind,
            barberName: latest.barber?.name ?? null,
            at: (latest.decidedAt ?? latest.createdAt).toISOString(),
          }
        : null,
    history: history.map((h) => ({
      id: h.id,
      source: h.source,
      reward: h.reward as RewardKind,
      stampsAdded: h.stampsAdded,
      note: h.note,
      barberName: h.barber?.name ?? null,
      at: (h.decidedAt ?? h.createdAt).toISOString(),
    })),
  };
}

export type CardSnapshot = Awaited<ReturnType<typeof cardSnapshot>>;
