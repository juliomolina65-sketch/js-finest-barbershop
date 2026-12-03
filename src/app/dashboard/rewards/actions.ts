"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentBarber } from "@/lib/auth";
import { getLocale } from "@/lib/i18n";
import {
  cardUrl,
  emailCardLink,
  findCardByToken,
  findOrCreateCard,
  getOrCreateCardForCustomer,
  qrSvg,
  recordVisit,
  type VisitResult,
} from "@/lib/rewards";
import { isPlaceholderEmail, phoneKey } from "@/lib/rewards-shared";

type Fail = { ok: false; error: string };
const NOT_SIGNED_IN: Fail = { ok: false, error: "Not signed in." };

/** Approve a customer's waiting check-in: adds the stamp and applies any reward. */
export async function approveCheckIn(checkInId: string): Promise<VisitResult | Fail> {
  const me = await getCurrentBarber();
  if (!me) return NOT_SIGNED_IN;
  if (typeof checkInId !== "string") return { ok: false, error: "NOT_FOUND" };
  const row = await prisma.checkIn.findUnique({ where: { id: checkInId }, select: { cardId: true, status: true } });
  if (!row) return { ok: false, error: "NOT_FOUND" };
  if (row.status !== "PENDING") return { ok: false, error: "NOT_PENDING" };
  const res = await recordVisit({ cardId: row.cardId, barberId: me.id, source: "CUSTOMER", pendingId: checkInId });
  if (!res.ok && res.error === "ALREADY_TODAY") {
    // Close the request so it doesn't sit in the list.
    await prisma.checkIn.updateMany({
      where: { id: checkInId, status: "PENDING" },
      data: { status: "REJECTED", decidedAt: new Date(), barberId: me.id },
    });
  }
  revalidatePath("/dashboard/rewards");
  return res;
}

export async function rejectCheckIn(checkInId: string): Promise<{ ok: boolean }> {
  const me = await getCurrentBarber();
  if (!me || typeof checkInId !== "string") return { ok: false };
  const res = await prisma.checkIn.updateMany({
    where: { id: checkInId, status: "PENDING" },
    data: { status: "REJECTED", decidedAt: new Date(), barberId: me.id },
  });
  revalidatePath("/dashboard/rewards");
  return { ok: res.count > 0 };
}

export type CustomerHit = {
  customerId: string;
  name: string;
  phone: string | null;
  email: string | null;
  hasCard: boolean;
  stamps: number;
  lifetimeVisits: number;
  banked: number;
};

/** Search customers by name or phone digits. */
export async function searchCustomers(q: string): Promise<CustomerHit[]> {
  const me = await getCurrentBarber();
  if (!me) return [];
  const query = String(q ?? "").trim().slice(0, 60);
  if (query.length < 2) return [];
  const digits = query.replace(/\D/g, "");

  const byName = await prisma.customer.findMany({
    where: { name: { contains: query } },
    include: { rewardCard: true },
    take: 20,
  });
  let byPhone: typeof byName = [];
  if (digits.length >= 3) {
    // Phones are stored as typed ("(214) 555-..."), so compare digits in JS.
    const withPhone = await prisma.customer.findMany({
      where: { phone: { not: null } },
      include: { rewardCard: true },
      take: 5000,
    });
    byPhone = withPhone.filter((c) => (c.phone ?? "").replace(/\D/g, "").includes(digits)).slice(0, 20);
  }
  const seen = new Set<string>();
  return [...byPhone, ...byName]
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)))
    .slice(0, 20)
    .map((c) => ({
      customerId: c.id,
      name: c.name,
      phone: c.phone,
      email: isPlaceholderEmail(c.email) ? null : c.email,
      hasCard: Boolean(c.rewardCard),
      stamps: c.rewardCard?.stamps ?? 0,
      lifetimeVisits: c.rewardCard?.lifetimeVisits ?? 0,
      banked: (c.rewardCard?.halfOffBanked ?? 0) + (c.rewardCard?.freeBanked ?? 0),
    }));
}

/** Barber checks a customer in directly (no card yet → one is created). */
export async function checkInCustomer(customerId: string): Promise<VisitResult | Fail> {
  const me = await getCurrentBarber();
  if (!me) return NOT_SIGNED_IN;
  const customer = typeof customerId === "string" ? await prisma.customer.findUnique({ where: { id: customerId } }) : null;
  if (!customer) return { ok: false, error: "NOT_FOUND" };
  const { card, created } = await getOrCreateCardForCustomer(customer);
  if (created) await emailCardLink(card, await getLocale());
  const res = await recordVisit({ cardId: card.id, barberId: me.id, source: "BARBER" });
  revalidatePath("/dashboard/rewards");
  return res;
}

export type ScannedCard = {
  ok: true;
  token: string;
  name: string;
  stamps: number;
  lifetimeVisits: number;
  halfOffBanked: number;
  freeBanked: number;
};

/** Look up a card from a scanned QR (the token in its /card/<token> link). */
export async function lookupScannedCard(token: string): Promise<ScannedCard | Fail> {
  const me = await getCurrentBarber();
  if (!me) return NOT_SIGNED_IN;
  const card = await findCardByToken(token);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  return {
    ok: true,
    token: card.token,
    name: card.customer.name,
    stamps: card.stamps,
    lifetimeVisits: card.lifetimeVisits,
    halfOffBanked: card.halfOffBanked,
    freeBanked: card.freeBanked,
  };
}

export async function checkInScannedCard(token: string): Promise<VisitResult | Fail> {
  const me = await getCurrentBarber();
  if (!me) return NOT_SIGNED_IN;
  const card = await findCardByToken(token);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  const res = await recordVisit({ cardId: card.id, barberId: me.id, source: "SCAN" });
  revalidatePath("/dashboard/rewards");
  return res;
}

export type NewCardResult = { ok: true; existing: boolean; name: string; qrSvg: string; url: string } | Fail;

/** "New rewards card" at the chair: returns a QR of the card link for the customer to scan. */
export async function createCardAtShop(input: { name: string; phone: string; email: string }): Promise<NewCardResult> {
  const me = await getCurrentBarber();
  if (!me) return NOT_SIGNED_IN;
  const name = String(input?.name ?? "").trim();
  const phone = String(input?.phone ?? "").trim();
  const email = String(input?.email ?? "").trim().toLowerCase();
  if (!name || name.length > 80) return { ok: false, error: "name" };
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 200 && !isPlaceholderEmail(email);
  if (!phoneKey(phone) && !validEmail) return { ok: false, error: "contact" };

  // Staff are trusted: an existing card is shown so the customer can scan it.
  const res = await findOrCreateCard({ name, phone: phone || null, email: validEmail ? email : null });
  if (res.kind === "created") await emailCardLink(res.card, await getLocale());
  const url = await cardUrl(res.card.token);
  revalidatePath("/dashboard/rewards");
  return { ok: true, existing: res.kind === "existing", name: res.card.customer.name, qrSvg: await qrSvg(url), url };
}
