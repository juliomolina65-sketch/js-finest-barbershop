/**
 * Days off (server-only: talks to the database). A TimeOff row takes one
 * shop-local date off for one barber — all day, or only part of it — without
 * touching the weekly schedule. Browser-safe helpers live in booking-shared.ts.
 */
import { prisma } from "./db";
import { formatLocalDate, type TimeOffLite } from "./booking-shared";

/** Today as shop-local YYYY-MM-DD (the server runs with TZ=America/Chicago). */
export function todayDateStr(): string {
  return formatLocalDate(new Date());
}

function toLite(r: {
  id: string;
  date: string;
  allDay: boolean;
  start: string | null;
  end: string | null;
  note: string | null;
}): TimeOffLite {
  return { id: r.id, date: r.date, allDay: r.allDay, start: r.start, end: r.end, note: r.note };
}

/** Map key used by getTimeOffMap. */
export function timeOffKey(barberId: string, date: string): string {
  return `${barberId}|${date}`;
}

/**
 * All time off for these barbers between two dates (inclusive), keyed by
 * timeOffKey(barberId, date). Pass no barber ids to load every barber.
 */
export async function getTimeOffMap(
  fromDate: string,
  toDate: string,
  barberIds?: string[]
): Promise<Map<string, TimeOffLite>> {
  const rows = await prisma.timeOff.findMany({
    where: {
      date: { gte: fromDate, lte: toDate },
      ...(barberIds ? { barberId: { in: barberIds } } : {}),
    },
  });
  const map = new Map<string, TimeOffLite>();
  for (const r of rows) map.set(timeOffKey(r.barberId, r.date), toLite(r));
  return map;
}

/** One barber's time off for one date, or null. */
export async function getTimeOffFor(barberId: string, date: string): Promise<TimeOffLite | null> {
  const r = await prisma.timeOff.findUnique({ where: { barberId_date: { barberId, date } } });
  return r ? toLite(r) : null;
}

/** A barber's days off from today on (past days drop off automatically). */
export async function getUpcomingTimeOff(barberId: string): Promise<TimeOffLite[]> {
  const rows = await prisma.timeOff.findMany({
    where: { barberId, date: { gte: todayDateStr() } },
    orderBy: { date: "asc" },
  });
  return rows.map(toLite);
}
