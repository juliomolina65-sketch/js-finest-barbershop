"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getCurrentBarber } from "@/lib/auth";
import { getVapidPublicKey, sendPushToBarbers } from "@/lib/push";

export type PushActionResult = { ok: true } | { ok: false; error: string };

/** Public VAPID key for pushManager.subscribe(). Requires a logged-in barber. */
export async function getPushPublicKey(): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  const barber = await getCurrentBarber();
  if (!barber) return { ok: false, error: "Not signed in." };
  try {
    return { ok: true, key: await getVapidPublicKey() };
  } catch {
    return { ok: false, error: "Notifications aren't available right now. Try again later." };
  }
}

type SubscriptionInput = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Saves (or re-assigns) this device's push subscription to the current barber. */
export async function savePushSubscription(sub: SubscriptionInput): Promise<PushActionResult> {
  const barber = await getCurrentBarber();
  if (!barber) return { ok: false, error: "Not signed in." };

  const endpoint = String(sub?.endpoint ?? "");
  const p256dh = String(sub?.keys?.p256dh ?? "");
  const auth = String(sub?.keys?.auth ?? "");
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 2000 || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) {
    return { ok: false, error: "That subscription doesn't look right." };
  }
  const userAgent = ((await headers()).get("user-agent") || "").slice(0, 300) || null;

  await prisma.pushSubscription.upsert({
    where: { endpoint },
    // Same phone, maybe a different barber logged in now: alerts follow whoever turned it on last.
    update: { barberId: barber.id, p256dh, auth, userAgent },
    create: { barberId: barber.id, endpoint, p256dh, auth, userAgent },
  });
  return { ok: true };
}

/** Removes this device's subscription (the "Turn off" link). */
export async function removePushSubscription(endpoint: string): Promise<PushActionResult> {
  const barber = await getCurrentBarber();
  if (!barber) return { ok: false, error: "Not signed in." };
  await prisma.pushSubscription.deleteMany({ where: { endpoint: String(endpoint ?? ""), barberId: barber.id } });
  return { ok: true };
}

/** Sends a test alert to every device the current barber turned notifications on for. */
export async function sendTestPush(): Promise<PushActionResult> {
  const barber = await getCurrentBarber();
  if (!barber) return { ok: false, error: "Not signed in." };
  const count = await prisma.pushSubscription.count({ where: { barberId: barber.id } });
  if (count === 0) return { ok: false, error: "No devices are set up yet. Tap Turn on notifications first." };
  await sendPushToBarbers([barber.id], {
    title: "Test from J's Finest ✅",
    body: "Booking alerts are on",
    url: "/dashboard",
  });
  return { ok: true };
}

/** "Yes, that's my email": hides the email banner for good (form action). */
export async function confirmAlertEmail(): Promise<void> {
  const barber = await getCurrentBarber();
  if (!barber) return;
  await prisma.barber.update({ where: { id: barber.id }, data: { alertEmailConfirmed: true } });
  revalidatePath("/dashboard", "layout");
}
