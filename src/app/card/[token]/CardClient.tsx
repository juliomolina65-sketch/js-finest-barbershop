"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LanguageToggle from "@/components/LanguageToggle";
import type { Locale } from "@/lib/i18n";
import type { RewardsDict } from "@/lib/i18n-rewards";
import type { CardSnapshot } from "@/lib/rewards";
import { CARD_SLOTS, FREE_SLOT, HALF_OFF_SLOT, SHOP_TZ, visitsUntilNextReward } from "@/lib/rewards-shared";
import { cancelCheckIn, getCardState, startCheckIn } from "./actions";

type Props = {
  token: string;
  name: string;
  referralCode: string;
  inviteUrl: string;
  qrSvg: string;
  initial: CardSnapshot;
  barbers: { id: string; name: string }[];
  preselectId: string | null;
  locale: Locale;
  t: RewardsDict["card"];
  slots: RewardsDict["slots"];
  lang: { otherLabel: string; switchTo: string };
};

type Step = "idle" | "armed" | "pick" | "sending";

const POLL_MS = 3000;
const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

export default function CardClient(p: Props) {
  const { t } = p;
  const [snap, setSnap] = useState<CardSnapshot>(p.initial);
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // The latest check-in decided while this page was open gets the big result banner.
  const [celebrate, setCelebrate] = useState<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pending = snap.latest?.status === "PENDING" ? snap.latest : null;

  const refresh = useCallback(async () => {
    const next = await getCardState(p.token).catch(() => null);
    if (!next) return;
    setSnap((prev) => {
      if (prev.latest?.status === "PENDING" && next.latest && next.latest.id === prev.latest.id && next.latest.status !== "PENDING") {
        setCelebrate(next.latest.id);
      }
      return next;
    });
  }, [p.token]);

  // Poll while a check-in is waiting for the barber.
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [pending, refresh]);

  // Refresh when the app comes back to the foreground (home-screen app resumes).
  useEffect(() => {
    const onVis = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refresh]);

  useEffect(() => () => {
    if (armTimer.current) clearTimeout(armTimer.current);
  }, []);

  function tapCheckIn() {
    setError(null);
    setCelebrate(null);
    if (step === "idle") {
      setStep("armed");
      if (armTimer.current) clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setStep((s) => (s === "armed" ? "idle" : s)), 5000);
      return;
    }
    if (step === "armed") {
      if (armTimer.current) clearTimeout(armTimer.current);
      setStep("pick");
    }
  }

  async function send(barberId: string) {
    setStep("sending");
    setError(null);
    const res = await startCheckIn(p.token, barberId).catch(() => null);
    if (!res || !res.ok) {
      setError(t.errors[res?.error ?? "generic"] ?? t.errors.generic);
      setStep("idle");
      await refresh();
      return;
    }
    await refresh();
    setStep("idle");
  }

  async function cancel() {
    if (!pending) return;
    await cancelCheckIn(p.token, pending.id).catch(() => null);
    await refresh();
  }

  async function share() {
    const text = `${t.shareText} ${p.inviteUrl}`;
    const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ title: "J's Finest Rewards", text: t.shareText, url: p.inviteUrl });
        return;
      } catch {
        /* cancelled: fall through to copy */
      }
    }
    await copy(text);
  }

  async function copy(text = p.inviteUrl) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const next = visitsUntilNextReward(snap.stamps);
  const nextLine =
    next.reward === "HALF_OFF"
      ? next.visits === 1
        ? t.nextHalfOne
        : fill(t.nextHalf, { n: next.visits })
      : next.visits === 1
        ? t.nextFreeOne
        : fill(t.nextFree, { n: next.visits });

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString(p.locale === "es" ? "es-US" : "en-US", {
      timeZone: SHOP_TZ,
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  const result = celebrate && snap.latest?.id === celebrate ? snap.latest : null;
  const sortedBarbers = p.preselectId
    ? [...p.barbers].sort((a, b) => (a.id === p.preselectId ? -1 : b.id === p.preselectId ? 1 : 0))
    : p.barbers;

  return (
    <main className="relative flex-1 bg-black/60">
      <div className="max-w-md mx-auto w-full px-4 pt-4 pb-16">
        {/* Top bar */}
        <div className="flex items-center justify-between mb-4">
          <a href="/" className="font-display text-lg tracking-wider text-logo-mark">
            J&apos;S FINEST
          </a>
          <LanguageToggle current={p.locale} otherLabel={p.lang.otherLabel} switchToLabel={p.lang.switchTo} variant="compact" />
        </div>

        {/* The card */}
        <section className="relative rounded-2xl border border-gold-400/60 bg-gradient-to-br from-green-900 via-black to-black p-5 shadow-[0_0_40px_rgba(212,175,55,0.18)] overflow-hidden">
          <div aria-hidden className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-gold-400/10 blur-2xl" />
          <p className="font-sans text-[10px] tracking-[0.4em] text-green-300">{t.eyebrow}</p>
          <h1 className="font-display text-2xl text-gold-gradient mt-1 mb-4 break-words">{fill(t.hi, { name: p.name.split(/\s+/)[0] })}</h1>

          <ol className="grid grid-cols-5 gap-2.5" aria-label={fill(t.stampsOf, { n: snap.stamps })}>
            {Array.from({ length: CARD_SLOTS }, (_, i) => i + 1).map((n) => {
              const filled = n <= snap.stamps;
              const special = n === HALF_OFF_SLOT || n === FREE_SLOT;
              return (
                <li key={n} className="flex flex-col items-center gap-1">
                  <div
                    className={`w-full aspect-square rounded-full flex items-center justify-center border-2 transition ${
                      filled
                        ? "bg-gradient-to-b from-gold-100 to-gold-600 border-gold-200 text-black shadow-[0_0_14px_rgba(212,175,55,0.45)]"
                        : special
                          ? "border-gold-400/80 border-dashed text-gold-200 bg-gold-400/5"
                          : "border-white/20 text-white/30"
                    }`}
                  >
                    {filled ? <ScissorsIcon /> : <span className="font-display text-sm">{n}</span>}
                  </div>
                  <span className={`h-3 font-sans text-[8.5px] font-bold tracking-wide whitespace-nowrap ${special ? "text-gold-200" : "text-transparent"}`}>
                    {n === HALF_OFF_SLOT ? p.slots.halfOff : n === FREE_SLOT ? p.slots.free : "."}
                  </span>
                </li>
              );
            })}
          </ol>

          <div className="mt-3 flex items-end justify-between gap-3">
            <div>
              <p className="font-sans text-sm font-semibold text-white">{fill(t.stampsOf, { n: snap.stamps })}</p>
              <p className="font-sans text-xs text-gold-100 mt-0.5">{nextLine}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="font-display text-2xl text-gold-gradient leading-none">{snap.lifetimeVisits}</p>
              <p className="font-sans text-[9px] tracking-[0.2em] text-white/50 mt-1 uppercase">{t.lifetime}</p>
            </div>
          </div>
        </section>

        {/* Banked rewards (from referral bonus stamps) */}
        {(snap.freeBanked > 0 || snap.halfOffBanked > 0) && (
          <div className="mt-4 rounded-xl border border-gold-400 bg-gold-400/15 px-4 py-3">
            {snap.freeBanked > 0 && <p className="font-display text-base text-gold-100">🎁 {t.bankedFree}{snap.freeBanked > 1 ? ` ×${snap.freeBanked}` : ""}</p>}
            {snap.halfOffBanked > 0 && <p className="font-display text-base text-gold-100">🎁 {t.bankedHalf}{snap.halfOffBanked > 1 ? ` ×${snap.halfOffBanked}` : ""}</p>}
            <p className="font-sans text-xs text-white/70 mt-1">{t.bankedNote}</p>
          </div>
        )}

        {/* Check-in area */}
        <section className="mt-5" aria-live="polite">
          {result && result.status === "APPROVED" ? (
            <ResultBanner t={t} status={result.status} reward={result.reward} />
          ) : pending ? (
            <div className="rounded-xl border border-green-400/50 bg-green-400/10 px-4 py-5 text-center">
              <div className="mx-auto mb-3 w-10 h-10 rounded-full border-4 border-green-300/30 border-t-green-300 animate-spin" aria-hidden />
              <p className="font-display text-lg text-white">{fill(t.waiting, { barber: pending.barberName ?? "" })}</p>
              <p className="font-sans text-xs text-white/60 mt-1">{t.waitingHint}</p>
              <button type="button" onClick={cancel} className="mt-3 font-sans text-xs text-white/60 underline underline-offset-2">
                {t.cancel}
              </button>
            </div>
          ) : snap.approvedToday ? (
            <ResultBanner t={t} status="DONE_TODAY" reward={snap.latest?.status === "APPROVED" ? snap.latest.reward : "NONE"} />
          ) : step === "pick" || step === "sending" ? (
            <div className="rounded-xl border border-gold-700/50 bg-bg-card/90 p-4">
              <p className="font-display text-lg text-gold-100 mb-3">{t.whoCuts}</p>
              <div className="grid gap-2">
                {sortedBarbers.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    disabled={step === "sending"}
                    onClick={() => send(b.id)}
                    className={`w-full px-4 py-4 rounded-lg text-left font-sans text-sm font-semibold tracking-wide transition disabled:opacity-60 ${
                      b.id === p.preselectId
                        ? "bg-gradient-to-b from-gold-100 to-gold-600 text-black"
                        : "border border-gold-700/50 text-white hover:border-gold-400"
                    }`}
                  >
                    {b.id === p.preselectId ? fill(t.send, { barber: b.name.toUpperCase() }) : b.name}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setStep("idle")} className="mt-3 w-full font-sans text-xs text-white/60 underline underline-offset-2">
                {t.cancel}
              </button>
            </div>
          ) : (
            <>
            {result?.status === "REJECTED" && (
              <div className="mb-3">
                <ResultBanner t={t} status="REJECTED" reward="NONE" />
              </div>
            )}
            <button
              type="button"
              onClick={tapCheckIn}
              className={`w-full rounded-2xl py-7 font-display text-2xl tracking-[0.2em] transition active:scale-[0.98] ${
                step === "armed"
                  ? "bg-green-400 text-black shadow-[0_0_40px_rgba(63,143,99,0.6)] animate-pulse"
                  : "bg-gradient-to-b from-gold-100 to-gold-600 text-black shadow-[0_0_40px_rgba(212,175,55,0.35)]"
              }`}
            >
              {step === "armed" ? t.tapAgain : t.checkIn}
            </button>
            </>
          )}
          {error && (
            <p className="mt-3 font-sans text-sm text-pole-red bg-pole-red/10 border border-pole-red/40 rounded-lg px-4 py-3" role="alert">
              {error}
            </p>
          )}
        </section>

        {/* Invite */}
        <section className="mt-6 rounded-xl border border-gold-700/40 bg-bg-card/80 p-4">
          <h2 className="font-display text-lg text-gold-100">{t.inviteHeading}</h2>
          <p className="font-sans text-sm text-white/70 mt-1">{t.inviteBody}</p>
          <div className="mt-3 flex items-center gap-2">
            <span className="font-sans text-[10px] tracking-[0.25em] text-green-300 uppercase">{t.yourCode}</span>
            <span className="font-display text-xl tracking-[0.25em] text-gold-gradient">{p.referralCode}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={share} className="py-3 rounded-lg bg-gradient-to-b from-gold-100 to-gold-600 text-black font-sans text-xs font-semibold tracking-[0.25em]">
              {t.share}
            </button>
            <button type="button" onClick={() => copy()} className="py-3 rounded-lg border border-gold-400/60 text-gold-100 font-sans text-xs font-semibold tracking-[0.25em]">
              {copied ? t.copied : t.copy}
            </button>
          </div>
          {snap.lifetimeBonus > 0 && (
            <p className="mt-3 font-sans text-xs text-green-200">
              {t.bonus}: +{snap.lifetimeBonus}
            </p>
          )}
        </section>

        {/* QR for the barber */}
        <section className="mt-6 rounded-xl border border-gold-700/40 bg-bg-card/80 p-4 text-center">
          <p className="font-sans text-[10px] tracking-[0.3em] text-green-300 uppercase mb-3">{t.qrHeading}</p>
          <div
            className="mx-auto w-48 h-48 bg-white rounded-lg p-1 [&>svg]:w-full [&>svg]:h-full"
            // SVG produced server-side by the qrcode library from our own URL.
            dangerouslySetInnerHTML={{ __html: p.qrSvg }}
          />
        </section>

        <HomeScreenTip t={t} />

        {/* History */}
        {snap.history.length > 0 && (
          <section className="mt-6">
            <h2 className="font-sans text-[10px] tracking-[0.3em] text-green-300 uppercase mb-2">{t.history}</h2>
            <ul className="divide-y divide-gold-700/20 border-y border-gold-700/20">
              {snap.history.map((h) => (
                <li key={h.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-sans text-sm text-white truncate">
                      {h.source === "REFERRAL" ? `${t.referralBonus}${h.note ? ` · ${h.note}` : ""}` : t.visit}
                      {h.barberName && h.source !== "REFERRAL" ? (
                        <span className="text-white/50"> · {fill(t.with, { barber: h.barberName })}</span>
                      ) : null}
                    </p>
                    {h.reward !== "NONE" && (
                      <p className="font-sans text-xs text-gold-200">{h.reward === "FREE" ? t.rewardFree : t.rewardHalf}</p>
                    )}
                  </div>
                  <span className="font-sans text-xs text-white/50 shrink-0">{fmtDate(h.at)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="mt-6 font-sans text-[11px] text-white/45 text-center">{t.privateNote}</p>
        <div className="mt-4 text-center">
          <a href="/book" className="inline-flex items-center px-5 py-2.5 text-xs tracking-[0.25em] font-semibold border border-green-400/60 text-green-100 rounded-sm">
            {t.bookNow}
          </a>
        </div>
      </div>
    </main>
  );
}

function ResultBanner({
  t,
  status,
  reward,
}: {
  t: RewardsDict["card"];
  status: "PENDING" | "APPROVED" | "REJECTED" | "DONE_TODAY";
  reward: "NONE" | "HALF_OFF" | "FREE";
}) {
  if (status === "REJECTED") {
    return (
      <div className="rounded-xl border border-pole-red/50 bg-pole-red/10 px-4 py-5 text-center">
        <p className="font-sans text-sm text-white">{t.rejected}</p>
      </div>
    );
  }
  const big = reward === "FREE" ? t.rewardFree : reward === "HALF_OFF" ? t.rewardHalf : null;
  return (
    <div className={`rounded-xl px-4 py-5 text-center ${big ? "border-2 border-gold-200 bg-gold-400/20" : "border border-green-400/60 bg-green-400/10"}`}>
      <p className="text-4xl" aria-hidden>✅</p>
      <p className="font-display text-xl text-white mt-1">{status === "DONE_TODAY" ? t.doneToday : t.approved}</p>
      {big ? (
        <>
          <p className="font-display text-2xl text-gold-gradient mt-2">{big}</p>
          <p className="font-sans text-xs text-white/70 mt-1">{t.rewardNote}</p>
        </>
      ) : (
        status !== "DONE_TODAY" && <p className="font-sans text-sm text-white/70 mt-1">{t.stampAdded}</p>
      )}
    </div>
  );
}

function HomeScreenTip({ t }: { t: RewardsDict["card"] }) {
  const [platform, setPlatform] = useState<"ios" | "android" | "other" | "installed" | null>(null);
  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    const ua = navigator.userAgent;
    // Read once on mount; the platform can't change while the page is open.
    setPlatform(standalone ? "installed" : /iPad|iPhone|iPod/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "other");
  }, []);
  if (!platform || platform === "installed") return null;
  return (
    <section className="mt-6 rounded-xl border border-green-400/40 bg-green-400/5 p-4">
      <h2 className="font-display text-base text-gold-100">📲 {t.homeHeading}</h2>
      {platform !== "android" && <p className="font-sans text-sm text-white/75 mt-1">{t.homeIos}</p>}
      {platform !== "ios" && <p className="font-sans text-sm text-white/75 mt-1">{t.homeAndroid}</p>}
    </section>
  );
}

function ScissorsIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-1/2 h-1/2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12" />
    </svg>
  );
}
