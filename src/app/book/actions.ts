"use server";

import { cookies } from "next/headers";
import { getLocale } from "@/lib/i18n";
import {
  createReservation,
  getAvailableSlots,
  type Slot,
  type ReservationResult,
} from "@/lib/booking";

export async function fetchSlots(
  dateStr: string,
  serviceId: string
): Promise<Slot[]> {
  return getAvailableSlots(dateStr, serviceId);
}

export async function reserveAppointment(params: {
  serviceId: string;
  startAt: string;
  preferredBarberId: string | null;
  customer: { name: string; email: string; phone: string };
  notes?: string;
}): Promise<ReservationResult> {
  // Language + invite code come from the visitor's cookies, not the client.
  const [locale, jar] = await Promise.all([getLocale(), cookies()]);
  return createReservation({
    ...params,
    locale,
    refCode: jar.get("jsf_ref")?.value ?? null,
  });
}
