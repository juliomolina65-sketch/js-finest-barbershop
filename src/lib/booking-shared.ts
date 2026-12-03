/**
 * Booking types and helpers that are safe to use in the browser.
 * (booking.ts itself is server-only: it talks to the database and sends emails.)
 */

/** Schedule entry stored as JSON on each Barber row. */
export type ScheduleDay = {
  /** 0 = Sunday ... 6 = Saturday */
  dayOfWeek: number;
  /** "HH:MM" 24-hour, or null when closed */
  open: string | null;
  close: string | null;
};

export type Slot = {
  /** ISO string for transport across the server/client boundary */
  startAt: string;
  endAt: string;
  /** IDs of barbers whose hours include this slot AND who have no confirmed conflict */
  availableBarberIds: string[];
};

/**
 * Returns YYYY-MM-DD for a Date in the LOCAL timezone (not UTC).
 * The booking system works in shop-local time.
 */
export function formatLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** A day (or part of a day) off, as sent to the browser. date = shop-local YYYY-MM-DD. */
export type TimeOffLite = {
  id: string;
  date: string;
  allDay: boolean;
  /** "HH:MM" — only for part-day time off */
  start: string | null;
  end: string | null;
  note?: string | null;
};

/** A working window inside one day, "HH:MM" 24-hour. */
export type WorkWindow = { open: string; close: string };

/**
 * The hours a barber actually works on one date: their weekly hours for that
 * weekday minus any time off. [] = not working that day. A part-day time off
 * can split the day into two windows (e.g. 9-12 and 3-7).
 * "HH:MM" strings are zero-padded, so plain string comparison orders them.
 */
export function workingWindows(
  day: ScheduleDay | null | undefined,
  off: Pick<TimeOffLite, "allDay" | "start" | "end"> | null | undefined
): WorkWindow[] {
  if (!day || !day.open || !day.close || day.close <= day.open) return [];
  const open = day.open;
  const close = day.close;
  if (!off) return [{ open, close }];
  if (off.allDay || !off.start || !off.end || off.end <= off.start) return [];
  const out: WorkWindow[] = [];
  if (off.start > open) out.push({ open, close: off.start < close ? off.start : close });
  if (off.end < close) out.push({ open: off.end > open ? off.end : open, close });
  return out.filter((w) => w.close > w.open);
}

/** True when [startMin, endMin] (minutes after midnight) fits inside one window. */
export function fitsInWindows(windows: WorkWindow[], startMin: number, endMin: number): boolean {
  return windows.some((w) => startMin >= hhmmToMin(w.open) && endMin <= hhmmToMin(w.close));
}

export function hhmmToMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}
