"use client";

/**
 * Days off UI: the "Days Off" card (pick a date → take it off, list + remove)
 * and the small banner/button on a single day in the calendar.
 * Browser-only: talks to the server through time-off-actions.ts.
 */
import { useState, useTransition } from "react";
import {
  addTimeOff,
  removeTimeOff,
  type TimeOffConflict,
} from "./time-off-actions";
import type { TimeOffLite } from "@/lib/booking-shared";
import type { Dict } from "@/lib/i18n";

type T = Dict["dashboard"]["timeOff"];

const SHOP_TZ = "America/Chicago";

function fmtDate(dateStr: string, locale: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function fmt12h(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

function fmtTime(iso: string, locale: string): string {
  return new Date(iso).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: SHOP_TZ,
  });
}

function fill(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/** "All day" or "Off 12:00 PM – 3:00 PM" */
function describe(off: Pick<TimeOffLite, "allDay" | "start" | "end">, t: T): string {
  if (off.allDay || !off.start || !off.end) return t.allDay;
  return fill(t.offFrom, { from: fmt12h(off.start), to: fmt12h(off.end) });
}

type Pending = {
  input: Parameters<typeof addTimeOff>[0];
  conflicts: TimeOffConflict[];
};

/** Shared save flow: save → if appointments exist, warn → save anyway. */
function useTakeOff() {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(input: Parameters<typeof addTimeOff>[0], onSaved?: () => void) {
    setError(null);
    setSavedAt(null);
    startTransition(async () => {
      const res = await addTimeOff(input);
      if (res.ok) {
        setPending(null);
        setSavedAt(Date.now());
        onSaved?.();
      } else if ("needsConfirm" in res) {
        setPending({ input, conflicts: res.conflicts });
      } else {
        setError(res.error);
      }
    });
  }

  function remove(id: string) {
    setError(null);
    setSavedAt(null);
    startTransition(async () => {
      const res = await removeTimeOff(id);
      if (!res.ok && "error" in res) setError(res.error);
    });
  }

  return {
    error,
    setError,
    pending,
    cancelPending: () => setPending(null),
    confirmPending: (onSaved?: () => void) =>
      pending && submit({ ...pending.input, force: true }, onSaved),
    savedAt,
    isPending,
    submit,
    remove,
  };
}

function ConflictWarning({
  date,
  conflicts,
  onConfirm,
  onCancel,
  isPending,
  t,
}: {
  date: string;
  conflicts: TimeOffConflict[];
  onConfirm: () => void;
  onCancel: () => void;
  isPending: boolean;
  t: T;
}) {
  const dateLabel = fmtDate(date, t.locale);
  return (
    <div
      role="alert"
      className="bg-pole-red/10 border border-pole-red/50 rounded-sm px-4 py-4 space-y-3"
    >
      <p className="font-display text-base text-white">
        {conflicts.length === 1
          ? fill(t.conflictOne, { date: dateLabel })
          : fill(t.conflictMany, { n: conflicts.length, date: dateLabel })}
      </p>
      <ul className="space-y-1">
        {conflicts.map((c) => (
          <li key={c.id} className="font-sans text-sm text-white/80">
            <span className="text-gold-100">{fmtTime(c.startAt, t.locale)}</span> ·{" "}
            {c.customerName} · <span className="text-white/60">{c.serviceName}</span>
          </li>
        ))}
      </ul>
      <p className="font-sans text-xs text-white/60">{t.conflictHint}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={isPending}
          className="px-4 py-2.5 text-[11px] tracking-[0.25em] font-semibold bg-pole-red/80 hover:bg-pole-red text-white rounded-sm transition disabled:opacity-50"
        >
          {isPending ? t.saving : t.saveAnyway}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={isPending}
          className="px-4 py-2.5 text-[11px] tracking-[0.25em] font-semibold border border-white/30 text-white/80 hover:border-white/60 rounded-sm transition disabled:opacity-50"
        >
          {t.keepWorking}
        </button>
      </div>
    </div>
  );
}

const inputCls =
  "w-full bg-bg-elevated border border-gold-700/40 rounded-sm px-3 py-2.5 font-sans text-sm text-white focus:outline-none focus:border-gold-400 [color-scheme:dark]";
const labelCls = "block font-sans text-[10px] tracking-[0.25em] text-green-300 mb-1";

export type TimeOffRow = TimeOffLite & { barberName?: string };

/**
 * "Days Off" card. For a barber it manages their own days off. With `barbers`
 * (owner/admin page) it shows a barber picker and every barber's days off.
 */
export function TimeOffCard({
  upcoming,
  todayStr,
  t,
  barbers,
  showIntro = true,
}: {
  upcoming: TimeOffRow[];
  todayStr: string;
  t: T;
  barbers?: { id: string; name: string }[];
  showIntro?: boolean;
}) {
  const [date, setDate] = useState("");
  const [partDay, setPartDay] = useState(false);
  const [start, setStart] = useState("12:00");
  const [end, setEnd] = useState("15:00");
  const [barberId, setBarberId] = useState(barbers?.[0]?.id ?? "");
  const flow = useTakeOff();

  function reset() {
    setDate("");
    setPartDay(false);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!date) {
      flow.setError(t.pickDate);
      return;
    }
    flow.submit(
      {
        date,
        allDay: !partDay,
        start: partDay ? start : null,
        end: partDay ? end : null,
        barberId: barbers ? barberId : null,
      },
      reset
    );
  }

  return (
    <div className="bg-bg-card border border-gold-700/40 rounded-sm p-4 sm:p-5 space-y-5">
      <div>
        <p className="font-sans text-[10px] tracking-[0.35em] text-green-300 mb-1">
          {t.eyebrow}
        </p>
        <h2 className="font-display text-2xl text-gold-gradient">{t.heading}</h2>
        {showIntro && (
          <p className="font-sans text-xs text-white/60 mt-1 max-w-xl">{t.intro}</p>
        )}
      </div>

      <form onSubmit={onSubmit} className="space-y-3">
        <div className={`grid gap-3 ${barbers ? "sm:grid-cols-2" : ""}`}>
          {barbers && (
            <label className="block">
              <span className={labelCls}>{t.barberLabel}</span>
              <select
                value={barberId}
                onChange={(e) => setBarberId(e.target.value)}
                className={inputCls}
              >
                {barbers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className={labelCls}>{t.dateLabel}</span>
            <input
              type="date"
              value={date}
              min={todayStr}
              onChange={(e) => {
                setDate(e.target.value);
                flow.cancelPending();
              }}
              className={inputCls}
            />
          </label>
        </div>

        <label className="flex w-fit items-center gap-2 cursor-pointer font-sans text-xs text-white/70">
          <input
            type="checkbox"
            checked={partDay}
            onChange={(e) => {
              setPartDay(e.target.checked);
              flow.cancelPending();
            }}
            className="accent-gold-400"
          />
          {t.partDay}
        </label>

        {partDay && (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelCls}>{t.from}</span>
              <input
                type="time"
                value={start}
                step={900}
                onChange={(e) => setStart(e.target.value)}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className={labelCls}>{t.to}</span>
              <input
                type="time"
                value={end}
                step={900}
                onChange={(e) => setEnd(e.target.value)}
                className={inputCls}
              />
            </label>
          </div>
        )}

        {flow.pending ? (
          <ConflictWarning
            date={flow.pending.input.date}
            conflicts={flow.pending.conflicts}
            onConfirm={() => flow.confirmPending(reset)}
            onCancel={flow.cancelPending}
            isPending={flow.isPending}
            t={t}
          />
        ) : (
          <button
            type="submit"
            disabled={flow.isPending}
            className="block w-full sm:w-auto px-6 py-3 text-[11px] tracking-[0.25em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition disabled:opacity-50"
          >
            {flow.isPending ? t.saving : t.takeOff}
          </button>
        )}

        {flow.error && (
          <p className="font-sans text-sm text-pole-red">{flow.error}</p>
        )}
        {flow.savedAt && !flow.error && (
          <p className="font-sans text-sm text-green-300">{t.saved}</p>
        )}
      </form>

      <div>
        <p className="font-sans text-[10px] tracking-[0.3em] text-green-300 mb-2">
          {t.upcoming}
        </p>
        {upcoming.length === 0 ? (
          <p className="font-sans text-sm text-white/50">{t.none}</p>
        ) : (
          <ul className="space-y-2">
            {upcoming.map((o) => (
              <li
                key={o.id}
                className="flex items-center justify-between gap-3 bg-bg-elevated border border-gold-700/30 rounded-sm px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="font-display text-sm text-gold-100">
                    {o.barberName ? `${o.barberName} · ` : ""}
                    {fmtDate(o.date, t.locale)}
                    {o.date === todayStr && (
                      <span className="ml-2 text-[10px] tracking-[0.25em] text-green-300">
                        ●
                      </span>
                    )}
                  </p>
                  <p className="font-sans text-xs text-white/55">
                    {describe(o, t)}
                    {o.note ? ` · ${o.note}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => flow.remove(o.id)}
                  disabled={flow.isPending}
                  className="shrink-0 px-3 py-1.5 text-[10px] tracking-[0.25em] font-semibold border border-pole-red/50 text-pole-red rounded-sm hover:bg-pole-red/10 transition disabled:opacity-50"
                >
                  {t.remove}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * One day in the calendar: shows "You're off this day" with a remove button,
 * or (when not off) a quick "Take the day off" button.
 */
export function DayOffBanner({
  dateStr,
  isToday,
  timeOff,
  canTakeOff,
  t,
}: {
  dateStr: string;
  isToday: boolean;
  timeOff: TimeOffLite | null;
  /** Show the quick "take the day off" button when not already off. */
  canTakeOff: boolean;
  t: T;
}) {
  const flow = useTakeOff();

  if (timeOff) {
    const msg =
      timeOff.allDay || !timeOff.start || !timeOff.end
        ? isToday
          ? t.dayOffTodayBanner
          : t.dayOffBanner
        : fill(t.partOffBanner, { from: fmt12h(timeOff.start), to: fmt12h(timeOff.end) });
    return (
      <div className="mb-4 bg-gold-400/10 border border-gold-400/50 rounded-sm px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="font-display text-base text-gold-100">
            <span className="mr-2 text-[10px] tracking-[0.25em] font-sans text-black bg-gold-200 px-1.5 py-0.5 rounded-sm align-middle">
              {timeOff.allDay ? t.dayOffTag : t.partOffTag}
            </span>
            {msg}
          </p>
          <p className="font-sans text-xs text-white/55 mt-1">{t.bannerHint}</p>
          {flow.error && <p className="font-sans text-sm text-pole-red mt-1">{flow.error}</p>}
        </div>
        <button
          type="button"
          onClick={() => flow.remove(timeOff.id)}
          disabled={flow.isPending}
          className="shrink-0 px-4 py-2 text-[10px] tracking-[0.25em] font-semibold border border-green-400/50 text-green-100 rounded-sm hover:bg-green-400/10 transition disabled:opacity-50"
        >
          {flow.isPending ? t.saving : t.removeDayOff}
        </button>
      </div>
    );
  }

  if (!canTakeOff) return null;

  return (
    <div className="mb-4 space-y-3">
      {flow.pending ? (
        <ConflictWarning
          date={dateStr}
          conflicts={flow.pending.conflicts}
          onConfirm={() => flow.confirmPending()}
          onCancel={flow.cancelPending}
          isPending={flow.isPending}
          t={t}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-bg-card/60 border border-dashed border-gold-700/40 rounded-sm px-4 py-2.5">
          <p className="font-sans text-xs text-white/60">{t.takeDayOffHint}</p>
          <button
            type="button"
            onClick={() => flow.submit({ date: dateStr, allDay: true })}
            disabled={flow.isPending}
            className="px-4 py-2 text-[10px] tracking-[0.25em] font-semibold border border-gold-400/50 text-gold-100 rounded-sm hover:bg-gold-400/10 transition disabled:opacity-50"
          >
            {flow.isPending ? t.saving : t.takeDayOff}
          </button>
        </div>
      )}
      {flow.error && <p className="font-sans text-sm text-pole-red">{flow.error}</p>}
    </div>
  );
}
