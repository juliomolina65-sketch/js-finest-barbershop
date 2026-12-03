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
