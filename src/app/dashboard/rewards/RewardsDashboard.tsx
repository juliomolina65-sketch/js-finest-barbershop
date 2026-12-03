"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { RewardsDict } from "@/lib/i18n-rewards";
import {
  approveCheckIn,
  checkInCustomer,
  checkInScannedCard,
  createCardAtShop,
  lookupScannedCard,
  rejectCheckIn,
  searchCustomers,
  type CustomerHit,
  type NewCardResult,
  type ScannedCard,
} from "./actions";
import QrScanner, { tokenFromScan } from "./QrScanner";

export type PendingRow = {
  id: string;
  name: string;
  phone: string | null;
  stamps: number;
  banked: number;
  barberId: string | null;
  barberName: string | null;
  createdAt: string;
};

export type OwnerStats = {
  close: { id: string; name: string; phone: string | null; stamps: number; banked: number }[];
  topReferrers: { name: string; count: number }[];
  perBarber: { name: string; half: number; free: number }[];
  cards: number;
  visitsThisMonth: number;
};

type T = RewardsDict["dash"];
type VisitRes = Awaited<ReturnType<typeof approveCheckIn>>;

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));

const REFRESH_MS = 5000;

export default function RewardsDashboard({
  t,
  meId,
  pending,
  owner,
}: {
  t: T;
  meId: string;
  pending: PendingRow[];
  owner: OwnerStats | null;
}) {
  const router = useRouter();
  const [result, setResult] = useState<VisitRes | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Keep the waiting list fresh (customers check in from their phones).
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [router]);

  function show(res: VisitRes) {
    setResult(res);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function approve(id: string) {
    setBusyId(id);
    const res = await approveCheckIn(id).catch(() => ({ ok: false as const, error: "generic" }));
    show(res);
    setBusyId(null);
    router.refresh();
  }
  async function reject(id: string) {
    setBusyId(id);
    await rejectCheckIn(id).catch(() => null);
    setBusyId(null);
    router.refresh();
  }

  return (
    <div className="space-y-8">
      {result && <VisitBanner t={t} res={result} onClose={() => setResult(null)} />}

      {/* 1) Pending check-ins */}
      <Block title={t.pending}>
        {pending.length === 0 ? (
          <p className="font-sans text-sm text-white/50">{t.pendingNone}</p>
        ) : (
          <ul className="space-y-3">
            {pending.map((p) => (
              <li
                key={p.id}
                className={`rounded-lg border p-4 ${p.barberId === meId ? "border-gold-400 bg-gold-400/10" : "border-gold-700/40 bg-bg-card/80"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display text-lg text-white break-words">{p.name}</p>
                    <p className="font-sans text-xs text-white/60">
                      {p.phone ? `${p.phone} · ` : ""}
                      {fill(t.stamps, { n: p.stamps })}
                    </p>
                    <p className={`font-sans text-[11px] tracking-wide mt-1 ${p.barberId === meId ? "text-gold-200" : "text-green-300"}`}>
                      {p.barberId === meId ? t.forYou : fill(t.forOther, { barber: p.barberName ?? "?" })}
                    </p>
                    {p.banked > 0 && <p className="font-sans text-xs text-gold-100 mt-1">🎁 {t.hasBanked}</p>}
                    {(p.stamps === 4 || p.stamps === 9) && (
                      <p className="font-sans text-xs text-gold-100 mt-1">{p.stamps === 4 ? t.rewardHalf : t.rewardFree}</p>
                    )}
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => approve(p.id)}
                    className="py-3 rounded-md bg-gradient-to-b from-gold-100 to-gold-600 text-black font-sans text-sm font-bold tracking-[0.25em] disabled:opacity-60"
                  >
                    {t.approve}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === p.id}
                    onClick={() => reject(p.id)}
                    className="px-4 py-3 rounded-md border border-white/20 text-white/70 font-sans text-xs disabled:opacity-60"
                  >
                    {t.reject}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Block>

      {/* 2) Search + direct check-in */}
      <SearchBlock t={t} onVisit={show} />

      {/* 3) Scan card */}
      <ScanBlock t={t} onVisit={show} />

      {/* 4) New card */}
      <NewCardBlock t={t} />

      {owner && <OwnerBlock t={t} s={owner} />}
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="font-sans text-xs tracking-[0.3em] text-green-300 uppercase mb-3">{title}</h2>
      {children}
    </section>
  );
}

function errorText(t: T, code: string): string {
  return (t.errors as Record<string, string>)[code] ?? t.errors.generic;
}

function VisitBanner({ t, res, onClose }: { t: T; res: VisitRes; onClose: () => void }) {
  if (!res.ok) {
    return (
      <div className="rounded-lg border border-pole-red/50 bg-pole-red/10 p-4 flex items-start justify-between gap-3" role="alert">
        <p className="font-sans text-sm text-white">{errorText(t, res.error)}</p>
        <button type="button" onClick={onClose} className="text-white/60 text-sm" aria-label="Close">✕</button>
      </div>
    );
  }
  const big = res.reward === "FREE" ? t.rewardFree : res.reward === "HALF_OFF" ? t.rewardHalf : null;
  return (
    <div
      className={`rounded-lg p-5 text-center relative ${big ? "border-2 border-gold-200 bg-gold-400/20" : "border border-green-400/60 bg-green-400/10"}`}
      role="status"
    >
      <button type="button" onClick={onClose} className="absolute top-2 right-3 text-white/60 text-sm" aria-label="Close">✕</button>
      <p className="font-sans text-sm text-white">✅ {fill(t.approvedMsg, { name: res.customerName })}</p>
      {big ? (
        <p className="font-display text-2xl sm:text-3xl text-gold-gradient mt-2">{big}</p>
      ) : (
        <p className="font-sans text-sm text-white/70 mt-1">{fill(t.noReward, { n: res.stamps })}</p>
      )}
    </div>
  );
}

function SearchBlock({ t, onVisit }: { t: T; onVisit: (r: VisitRes) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<CustomerHit[] | null>(null);
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      const id = setTimeout(() => setHits(null), 0);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => {
      startTransition(async () => setHits(await searchCustomers(query)));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);

  async function checkIn(customerId: string) {
    setBusy(customerId);
    const res = await checkInCustomer(customerId).catch(() => ({ ok: false as const, error: "generic" }));
    setBusy(null);
    onVisit(res);
    setHits(await searchCustomers(q.trim()));
  }

  return (
    <Block title={t.search}>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t.searchPlaceholder}
        className="w-full bg-bg-card border border-gold-700/40 rounded-md px-4 py-3 font-sans text-base text-white placeholder:text-white/30 focus:outline-none focus:border-green-400"
      />
      {isPending && <p className="font-sans text-xs text-white/40 mt-2">…</p>}
      {hits && hits.length === 0 && !isPending && <p className="font-sans text-sm text-white/50 mt-3">{t.searchNone}</p>}
      {hits && hits.length > 0 && (
        <ul className="mt-3 divide-y divide-gold-700/20 border-y border-gold-700/20">
          {hits.map((h) => (
            <li key={h.customerId} className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-sans text-sm font-semibold text-white truncate">{h.name}</p>
                <p className="font-sans text-xs text-white/50 truncate">
                  {[h.phone, h.email].filter(Boolean).join(" · ")}
                </p>
                <p className="font-sans text-xs text-gold-100">
                  {h.hasCard ? fill(t.stamps, { n: h.stamps }) : t.noCard}
                  {h.banked > 0 ? ` · 🎁 ${t.hasBanked}` : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={busy === h.customerId}
                onClick={() => checkIn(h.customerId)}
                className="shrink-0 px-4 py-2.5 rounded-md bg-gradient-to-b from-gold-100 to-gold-600 text-black font-sans text-xs font-bold tracking-[0.2em] disabled:opacity-60"
              >
                {t.checkIn}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function ScanBlock({ t, onVisit }: { t: T; onVisit: (r: VisitRes) => void }) {
  const [open, setOpen] = useState(false);
  const [scanKey, setScanKey] = useState(0);
  const [card, setCard] = useState<ScannedCard | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onResult(text: string) {
    const token = tokenFromScan(text);
    if (!token) {
      setMsg(t.scanBad);
      setScanKey((k) => k + 1);
      return;
    }
    const res = await lookupScannedCard(token).catch(() => null);
    if (!res || !res.ok) {
      setMsg(t.scanBad);
      setScanKey((k) => k + 1);
      return;
    }
    setMsg(null);
    setOpen(false);
    setCard(res);
  }

  async function checkIn() {
    if (!card) return;
    setBusy(true);
    const res = await checkInScannedCard(card.token).catch(() => ({ ok: false as const, error: "generic" }));
    setBusy(false);
    setCard(null);
    onVisit(res);
  }

  return (
    <Block title={t.scan}>
      <p className="font-sans text-sm text-white/60 mb-3">{t.scanHelp}</p>
      {open ? (
        <div className="space-y-3">
          <QrScanner
            key={scanKey}
            onResult={onResult}
            onError={() => {
              setOpen(false);
              setMsg(t.scanNoCamera);
            }}
          />
          <button type="button" onClick={() => setOpen(false)} className="w-full font-sans text-xs text-white/60 underline underline-offset-2">
            {t.scanStop}
          </button>
        </div>
      ) : card ? (
        <div className="rounded-lg border border-gold-400 bg-gold-400/10 p-4">
          <p className="font-display text-lg text-white">{card.name}</p>
          <p className="font-sans text-xs text-white/60">{fill(t.stamps, { n: card.stamps })}</p>
          {card.halfOffBanked + card.freeBanked > 0 && <p className="font-sans text-xs text-gold-100 mt-1">🎁 {t.hasBanked}</p>}
          {(card.stamps === 4 || card.stamps === 9) && (
            <p className="font-sans text-xs text-gold-100 mt-1">{card.stamps === 4 ? t.rewardHalf : t.rewardFree}</p>
          )}
          <div className="mt-3 grid grid-cols-[1fr_auto] gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={checkIn}
              className="py-3 rounded-md bg-gradient-to-b from-gold-100 to-gold-600 text-black font-sans text-sm font-bold tracking-[0.25em] disabled:opacity-60"
            >
              {t.checkIn}
            </button>
            <button type="button" onClick={() => setCard(null)} className="px-4 py-3 rounded-md border border-white/20 text-white/70 font-sans text-xs">
              ✕
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setMsg(null);
            setScanKey((k) => k + 1);
            setOpen(true);
          }}
          className="w-full py-3 rounded-md border border-gold-400/60 text-gold-100 font-sans text-sm font-semibold tracking-[0.25em]"
        >
          📷 {t.scanStart}
        </button>
      )}
      {msg && <p className="font-sans text-sm text-pole-red mt-2" role="alert">{msg}</p>}
    </Block>
  );
}

function NewCardBlock({ t }: { t: T }) {
  const [res, setRes] = useState<NewCardResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(fd: FormData) {
    startTransition(async () => {
      const r = await createCardAtShop({
        name: String(fd.get("name") ?? ""),
        phone: String(fd.get("phone") ?? ""),
        email: String(fd.get("email") ?? ""),
      }).catch(() => ({ ok: false as const, error: "generic" }));
      setRes(r);
    });
  }

  if (res?.ok) {
    return (
      <Block title={t.newCard}>
        <div className="rounded-lg border border-gold-400 bg-bg-card/90 p-4 text-center">
          <p className="font-sans text-sm text-white">{res.existing ? t.createdExisting : t.createdNew}</p>
          <p className="font-display text-xl text-gold-100 mt-1">{res.name}</p>
          <div
            className="mx-auto mt-3 w-64 h-64 max-w-full bg-white rounded-lg p-1 [&>svg]:w-full [&>svg]:h-full"
            dangerouslySetInnerHTML={{ __html: res.qrSvg }}
          />
          <button type="button" onClick={() => setRes(null)} className="mt-4 font-sans text-xs text-white/60 underline underline-offset-2">
            OK
          </button>
        </div>
      </Block>
    );
  }

  const input =
    "w-full bg-bg-card border border-gold-700/40 rounded-md px-4 py-3 font-sans text-base text-white placeholder:text-white/30 focus:outline-none focus:border-green-400";
  return (
    <Block title={t.newCard}>
      <p className="font-sans text-sm text-white/60 mb-3">{t.newCardHelp}</p>
      <form action={submit} className="space-y-2">
        <input name="name" required maxLength={80} placeholder={t.name} autoComplete="off" className={input} />
        <input name="phone" type="tel" maxLength={30} placeholder={t.phone} autoComplete="off" className={input} />
        <input name="email" type="email" maxLength={200} placeholder={t.email} autoComplete="off" className={input} />
        {res && !res.ok && <p className="font-sans text-sm text-pole-red" role="alert">{errorText(t, res.error)}</p>}
        <button
          type="submit"
          disabled={isPending}
          className="w-full py-3 rounded-md bg-gradient-to-b from-gold-100 to-gold-600 text-black font-sans text-sm font-bold tracking-[0.25em] disabled:opacity-60"
        >
          {t.create}
        </button>
      </form>
    </Block>
  );
}

function OwnerBlock({ t, s }: { t: T; s: OwnerStats }) {
  const o = t.owner;
  return (
    <section className="rounded-lg border border-gold-400/40 bg-bg-card/70 p-4 space-y-6">
      <div>
        <h2 className="font-display text-xl text-gold-100">{o.heading}</h2>
        <p className="font-sans text-xs text-white/60 mt-1">{fill(o.totals, { cards: s.cards, visits: s.visitsThisMonth })}</p>
      </div>
      <div>
        <h3 className="font-sans text-[11px] tracking-[0.25em] text-green-300 uppercase mb-2">{o.close}</h3>
        {s.close.length === 0 ? (
          <p className="font-sans text-sm text-white/50">{o.closeNone}</p>
        ) : (
          <ul className="space-y-1.5">
            {s.close.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 font-sans text-sm">
                <span className="text-white truncate">
                  {c.name}
                  {c.phone ? <span className="text-white/40"> · {c.phone}</span> : null}
                </span>
                <span className="text-gold-100 shrink-0">
                  {fill(t.stamps, { n: c.stamps })}
                  {c.banked > 0 ? " · 🎁" : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-sans text-[11px] tracking-[0.25em] text-green-300 uppercase mb-2">{o.topReferrers}</h3>
        {s.topReferrers.length === 0 ? (
          <p className="font-sans text-sm text-white/50">{o.topNone}</p>
        ) : (
          <ul className="space-y-1.5">
            {s.topReferrers.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 font-sans text-sm">
                <span className="text-white truncate">{r.name}</span>
                <span className="text-gold-100 shrink-0">{fill(o.friends, { n: r.count })}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div>
        <h3 className="font-sans text-[11px] tracking-[0.25em] text-green-300 uppercase mb-2">{o.perBarber}</h3>
        {s.perBarber.length === 0 ? (
          <p className="font-sans text-sm text-white/50">{o.perBarberNone}</p>
        ) : (
          <ul className="space-y-1.5">
            {s.perBarber.map((b, i) => (
              <li key={i} className="flex items-center justify-between gap-3 font-sans text-sm">
                <span className="text-white truncate">{b.name}</span>
                <span className="text-gold-100 shrink-0">
                  {o.half}: {b.half} · {o.free}: {b.free}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
