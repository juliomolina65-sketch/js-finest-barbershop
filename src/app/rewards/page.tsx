import type { Metadata } from "next";
import SiteHeader from "@/components/SiteHeader";
import RefCookie from "@/components/rewards/RefCookie";
import { getRewardsDict } from "@/lib/i18n-rewards";
import { normalizeReferralCode } from "@/lib/rewards";
import { CARD_SLOTS, FREE_SLOT, HALF_OFF_SLOT } from "@/lib/rewards-shared";
import RewardsForm from "./RewardsForm";

export async function generateMetadata(): Promise<Metadata> {
  const t = (await getRewardsDict()).rewardsPage;
  return { title: t.title, description: t.intro };
}

export default async function RewardsPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const { ref } = await searchParams;
  const refCode = normalizeReferralCode(ref);
  const r = await getRewardsDict();
  const t = r.rewardsPage;

  return (
    <main className="relative">
      <SiteHeader />
      <RefCookie code={refCode} />
      <section className="hero-glow relative overflow-hidden border-b border-gold-700/20">
        <div className="max-w-xl mx-auto px-4 sm:px-6 py-10 md:py-16 text-center">
          <p className="font-sans text-xs tracking-[0.4em] text-green-300 mb-3">{t.eyebrow}</p>
          <h1 className="font-display text-4xl md:text-5xl text-gold-gradient mb-4">{t.heading}</h1>
          <p className="font-sans text-base text-white/80">{t.intro}</p>

          {/* Mini card preview */}
          <div className="mt-8 grid grid-cols-5 gap-2 max-w-xs mx-auto" aria-hidden>
            {Array.from({ length: CARD_SLOTS }, (_, i) => i + 1).map((n) => (
              <div
                key={n}
                className={`aspect-square rounded-full border flex items-center justify-center text-[9px] font-semibold tracking-wide ${
                  n === HALF_OFF_SLOT || n === FREE_SLOT
                    ? "border-gold-400 text-gold-100 bg-gold-400/10"
                    : "border-gold-700/50 text-white/30"
                }`}
              >
                {n === HALF_OFF_SLOT ? r.slots.halfOff : n === FREE_SLOT ? r.slots.free : n}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="max-w-xl mx-auto w-full px-4 sm:px-6 py-10">
        <ol className="space-y-3 mb-8">
          {[t.step1, t.step2, t.step3].map((s, i) => (
            <li key={i} className="flex gap-3 items-start">
              <span className="shrink-0 w-7 h-7 rounded-full border border-gold-400/60 text-gold-100 font-display text-sm flex items-center justify-center">
                {i + 1}
              </span>
              <span className="font-sans text-sm text-white/80 pt-1">{s}</span>
            </li>
          ))}
        </ol>
        <div className="bg-bg-card/90 border border-gold-700/30 rounded-sm p-5 sm:p-7">
          <RewardsForm t={t} refCode={refCode} />
        </div>
      </section>
    </main>
  );
}
