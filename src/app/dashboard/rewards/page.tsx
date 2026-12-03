import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentBarber } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getRewardsDict } from "@/lib/i18n-rewards";
import { shopDayKey } from "@/lib/rewards-shared";
import RewardsDashboard, { type OwnerStats, type PendingRow } from "./RewardsDashboard";

export const dynamic = "force-dynamic";

const PENDING_WINDOW_MS = 6 * 60 * 60 * 1000;

export default async function DashboardRewardsPage() {
  const barber = await getCurrentBarber();
  if (!barber) redirect("/login");
  const r = await getRewardsDict();
  const t = r.dash;

  const pendingRows = await prisma.checkIn.findMany({
    where: { status: "PENDING", createdAt: { gt: new Date(Date.now() - PENDING_WINDOW_MS) } },
    include: {
      card: { include: { customer: { select: { name: true, phone: true } } } },
      barber: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  const pending: PendingRow[] = pendingRows
    .map((c) => ({
      id: c.id,
      name: c.card.customer.name,
      phone: c.card.customer.phone,
      stamps: c.card.stamps,
      banked: c.card.halfOffBanked + c.card.freeBanked,
      barberId: c.barber?.id ?? null,
      barberName: c.barber?.name ?? null,
      createdAt: c.createdAt.toISOString(),
    }))
    // Requests for this barber first.
    .sort((a, b) => Number(b.barberId === barber.id) - Number(a.barberId === barber.id));

  let owner: OwnerStats | null = null;
  if (barber.isOwner || barber.isAdmin) {
    const monthStart = `${shopDayKey().slice(0, 7)}-01`;
    const [close, referrerGroups, rewardGroups, cardCount, visitsThisMonth, barbers] = await Promise.all([
      prisma.rewardCard.findMany({
        where: {
          OR: [{ stamps: { in: [3, 4, 8, 9] } }, { halfOffBanked: { gt: 0 } }, { freeBanked: { gt: 0 } }],
        },
        include: { customer: { select: { name: true, phone: true } } },
        orderBy: { stamps: "desc" },
        take: 15,
      }),
      prisma.rewardCard.groupBy({
        by: ["referredById"],
        where: { referredById: { not: null }, referralCredited: true },
        _count: { _all: true },
        orderBy: { _count: { referredById: "desc" } },
        take: 5,
      }),
      prisma.checkIn.groupBy({
        by: ["barberId", "reward"],
        where: { status: "APPROVED", reward: { not: "NONE" }, dayKey: { gte: monthStart } },
        _count: { _all: true },
      }),
      prisma.rewardCard.count(),
      prisma.checkIn.count({ where: { status: "APPROVED", source: { not: "REFERRAL" }, dayKey: { gte: monthStart } } }),
      prisma.barber.findMany({ select: { id: true, name: true } }),
    ]);
    const refIds = referrerGroups.map((g) => g.referredById).filter((x): x is string => Boolean(x));
    const refCards = await prisma.rewardCard.findMany({
      where: { id: { in: refIds } },
      include: { customer: { select: { name: true } } },
    });
    const barberName = new Map(barbers.map((b) => [b.id, b.name]));
    const perBarber = new Map<string, { name: string; half: number; free: number }>();
    for (const g of rewardGroups) {
      const key = g.barberId ?? "-";
      const row = perBarber.get(key) ?? { name: barberName.get(key) ?? "—", half: 0, free: 0 };
      if (g.reward === "FREE") row.free += g._count._all;
      else row.half += g._count._all;
      perBarber.set(key, row);
    }
    owner = {
      close: close.map((c) => ({
        id: c.id,
        name: c.customer.name,
        phone: c.customer.phone,
        stamps: c.stamps,
        banked: c.halfOffBanked + c.freeBanked,
      })),
      topReferrers: referrerGroups.map((g) => ({
        name: refCards.find((c) => c.id === g.referredById)?.customer.name ?? "—",
        count: g._count._all,
      })),
      perBarber: [...perBarber.values()].sort((a, b) => b.free + b.half - (a.free + a.half)),
      cards: cardCount,
      visitsThisMonth,
    };
  }

  return (
    <section className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-6 md:py-10">
      <div className="mb-5">
        <Link href="/dashboard" className="font-sans text-xs tracking-[0.3em] text-green-300 hover:text-gold-200 transition">
          {t.back}
        </Link>
      </div>
      <p className="font-sans text-xs tracking-[0.4em] text-green-300">{t.eyebrow}</p>
      <h1 className="font-display text-3xl md:text-4xl text-gold-gradient mt-1 mb-6">{t.title}</h1>
      <RewardsDashboard t={t} meId={barber.id} pending={pending} owner={owner} />
    </section>
  );
}
