"use server";

import { prisma } from "@/lib/db";
import {
  cardSnapshot,
  findCardByToken,
  requestCheckIn,
  type CardSnapshot,
  type RequestCheckInResult,
} from "@/lib/rewards";

/** Polled by the card page (counters + latest check-in). */
export async function getCardState(token: string): Promise<CardSnapshot | null> {
  const card = await findCardByToken(token);
  if (!card) return null;
  return cardSnapshot(card);
}

/** Customer taps CHECK IN and picks today's barber → PENDING check-in + push to that barber. */
export async function startCheckIn(token: string, barberId: string): Promise<RequestCheckInResult> {
  const card = await findCardByToken(token);
  if (!card) return { ok: false, error: "NOT_FOUND" };
  if (typeof barberId !== "string" || barberId.length > 64) return { ok: false, error: "BAD_BARBER" };
  return requestCheckIn(card, barberId);
}

/** Customer cancels their own waiting check-in. */
export async function cancelCheckIn(token: string, checkInId: string): Promise<{ ok: boolean }> {
  const card = await findCardByToken(token);
  if (!card || typeof checkInId !== "string") return { ok: false };
  const res = await prisma.checkIn.updateMany({
    where: { id: checkInId, cardId: card.id, status: "PENDING" },
    data: { status: "CANCELLED", decidedAt: new Date() },
  });
  return { ok: res.count > 0 };
}
