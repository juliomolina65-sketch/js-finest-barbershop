"use server";

import { getLocale } from "@/lib/i18n";
import { rewardsDictFor } from "@/lib/i18n-rewards";
import {
  cardUrl,
  clientIp,
  emailCardLink,
  findOrCreateCard,
  rateLimited,
} from "@/lib/rewards";
import { isPlaceholderEmail, phoneKey } from "@/lib/rewards-shared";

export type GetCardResult =
  | { ok: true; kind: "created"; url: string }
  | { ok: true; kind: "existing"; emailed: boolean }
  | { ok: false; error: string };

/** Public /rewards form: find or create the customer's card. */
export async function getMyCard(input: {
  name: string;
  phone: string;
  email: string;
  ref?: string | null;
}): Promise<GetCardResult> {
  const locale = await getLocale();
  const t = rewardsDictFor(locale).rewardsPage.errors;

  const name = String(input?.name ?? "").trim();
  const email = String(input?.email ?? "").trim().toLowerCase();
  const phone = String(input?.phone ?? "").trim();
  if (!name || name.length > 80) return { ok: false, error: t.name };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200 || isPlaceholderEmail(email))
    return { ok: false, error: t.email };
  if (!phoneKey(phone) || phone.length > 30) return { ok: false, error: t.phone };

  const ip = await clientIp();
  if (rateLimited(`rewards:${ip}`, 8, 10 * 60 * 1000) || rateLimited(`rewards-email:${email}`, 4, 10 * 60 * 1000)) {
    return { ok: false, error: t.rate };
  }

  try {
    const res = await findOrCreateCard({ name, email, phone, refCode: input?.ref ?? null });
    if (res.kind === "created") {
      await emailCardLink(res.card, locale);
      return { ok: true, kind: "created", url: await cardUrl(res.card.token) };
    }
    // A card already exists: never show it here — send the link to its owner's email.
    const emailed = await emailCardLink(res.card, locale);
    return { ok: true, kind: "existing", emailed: emailed || !isPlaceholderEmail(res.card.customer.email) };
  } catch (err) {
    console.error("[rewards] getMyCard failed:", (err as Error)?.message ?? err);
    return { ok: false, error: t.generic };
  }
}
