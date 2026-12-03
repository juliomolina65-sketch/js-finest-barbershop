"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentBarber } from "@/lib/auth";
import { hhmmToMin } from "@/lib/booking-shared";
import { todayDateStr } from "@/lib/time-off";

/** An appointment already on the books for the day being taken off. */
export type TimeOffConflict = {
  id: string;
  startAt: string; // ISO
  customerName: string;
  serviceName: string;
  status: string;
};

export type TimeOffActionResult =
  | { ok: true }
  | { ok: false; error: string }
  /** Appointments exist that day — ask the barber, then call again with force. */
  | { ok: false; needsConfirm: true; conflicts: TimeOffConflict[] };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

/** Furthest ahead a day off can be taken (keeps typos like 2062 out). */
const MAX_DAYS_AHEAD = 400;

function revalidateAll(slug?: string) {
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/calendar");
  revalidatePath("/dashboard/admin");
  revalidatePath("/book");
  if (slug) revalidatePath(`/barbers/${slug}`);
}

/**
 * Take a date (or part of it) off. Weekly hours are not touched. If the barber
 * already has booked appointments in that time, the first call returns them
 * (needsConfirm) so the UI can warn; calling again with force saves anyway.
 * Nothing is cancelled automatically.
 *
 * barberId: owners/admins may set it to manage another barber's days off.
 */
export async function addTimeOff(input: {
  date: string;
  allDay: boolean;
  start?: string | null;
  end?: string | null;
  note?: string | null;
  force?: boolean;
  barberId?: string | null;
}): Promise<TimeOffActionResult> {
  const current = await getCurrentBarber();
  if (!current) return { ok: false, error: "Please log in again." };

  let barberId = current.id;
  let slug = current.slug;
  if (input.barberId && input.barberId !== current.id) {
    if (!current.isOwner && !current.isAdmin) {
      return { ok: false, error: "Only the owner or an admin can change another barber's days off." };
    }
    const other = await prisma.barber.findUnique({ where: { id: input.barberId } });
    if (!other) return { ok: false, error: "Barber not found." };
    barberId = other.id;
    slug = other.slug;
  }

  const date = String(input.date ?? "").trim();
  if (!DATE_RE.test(date)) return { ok: false, error: "Pick a date." };
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(y, m - 1, d);
  if (Number.isNaN(day.getTime()) || day.getMonth() !== m - 1) {
    return { ok: false, error: "That date isn't valid." };
  }
  const today = todayDateStr();
  if (date < today) return { ok: false, error: "That day has already passed." };
  const limit = new Date();
  limit.setDate(limit.getDate() + MAX_DAYS_AHEAD);
  if (day > limit) return { ok: false, error: "Pick a date within the next year." };

  const allDay = input.allDay !== false;
  let start: string | null = null;
  let end: string | null = null;
  if (!allDay) {
    start = String(input.start ?? "").trim();
    end = String(input.end ?? "").trim();
    if (!TIME_RE.test(start) || !TIME_RE.test(end)) {
      return { ok: false, error: "Pick the from and to times." };
    }
    if (end <= start) return { ok: false, error: "The 'to' time must be after the 'from' time." };
  }
  const note = String(input.note ?? "").trim().slice(0, 200) || null;

  // Booked/claimed appointments (and requests that named this barber) in the
  // time being taken off.
  if (!input.force) {
    const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0);
    const dayEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
    const rows = await prisma.appointment.findMany({
      where: {
        startAt: { gte: dayStart, lte: dayEnd },
        status: { in: ["PENDING", "CONFIRMED"] },
        OR: [
          { claimedById: barberId },
          { preferredBarberId: barberId, claimedById: null, status: "PENDING" },
        ],
      },
      include: { customer: true, service: true },
      orderBy: { startAt: "asc" },
    });
    const conflicts = rows.filter((a) => {
      if (allDay) return true;
      const s = a.startAt.getHours() * 60 + a.startAt.getMinutes();
      const e = a.endAt.getHours() * 60 + a.endAt.getMinutes();
      return s < hhmmToMin(end!) && e > hhmmToMin(start!);
    });
    if (conflicts.length > 0) {
      return {
        ok: false,
        needsConfirm: true,
        conflicts: conflicts.map((a) => ({
          id: a.id,
          startAt: a.startAt.toISOString(),
          customerName: a.customer.name,
          serviceName: a.service.name,
          status: a.status,
        })),
      };
    }
  }

  await prisma.timeOff.upsert({
    where: { barberId_date: { barberId, date } },
    create: { barberId, date, allDay, start, end, note },
    update: { allDay, start, end, note },
  });

  revalidateAll(slug);
  return { ok: true };
}

/** Remove a day off. Barbers can remove their own; owners/admins anyone's. */
export async function removeTimeOff(id: string): Promise<TimeOffActionResult> {
  const current = await getCurrentBarber();
  if (!current) return { ok: false, error: "Please log in again." };

  const row = await prisma.timeOff.findUnique({
    where: { id },
    include: { barber: { select: { slug: true } } },
  });
  if (!row) return { ok: true }; // already gone
  if (row.barberId !== current.id && !current.isOwner && !current.isAdmin) {
    return { ok: false, error: "That isn't your day off." };
  }

  await prisma.timeOff.delete({ where: { id } });
  revalidateAll(row.barber.slug);
  return { ok: true };
}
