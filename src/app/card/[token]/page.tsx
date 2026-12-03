import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDict, getLocale } from "@/lib/i18n";
import { getRewardsDict } from "@/lib/i18n-rewards";
import {
  cardSnapshot,
  cardUrl,
  checkInBarberChoices,
  findCardByToken,
  inviteUrl,
  looksLikeToken,
  qrSvg,
} from "@/lib/rewards";
import CardClient from "./CardClient";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const t = (await getRewardsDict()).card;
  return {
    title: t.title,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    // Home-screen icon opens this card, not the homepage.
    manifest: looksLikeToken(token) ? `/card/${token}/manifest.webmanifest` : undefined,
    appleWebApp: { capable: true, title: "J's Rewards", statusBarStyle: "black-translucent" },
  };
}

export default async function CardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const card = await findCardByToken(token);
  if (!card) notFound();

  const [snapshot, choices, url, invite, locale, r, lt] = await Promise.all([
    cardSnapshot(card),
    checkInBarberChoices(card.customerId),
    cardUrl(card.token),
    inviteUrl(card.referralCode),
    getLocale(),
    getRewardsDict(),
    getDict().then((d) => d.langToggle),
  ]);
  const qr = await qrSvg(url);

  return (
    <CardClient
      token={card.token}
      name={card.customer.name}
      referralCode={card.referralCode}
      inviteUrl={invite}
      qrSvg={qr}
      initial={snapshot}
      barbers={choices.barbers}
      preselectId={choices.preselectId}
      locale={locale}
      t={r.card}
      slots={r.slots}
      lang={{ otherLabel: lt.otherLabel, switchTo: lt.switchTo }}
    />
  );
}
