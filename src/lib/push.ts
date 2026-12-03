import webpush from "web-push";
import { prisma } from "./db";

/**
 * Web-push (lock-screen) notifications for barbers. SERVER ONLY — never import
 * this from a "use client" file; web-push pulls in Node crypto/https.
 *
 * VAPID keys need zero setup: if VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY aren't set,
 * a key pair is generated on first use and stored in the AppSetting table, then
 * reused forever (changing it would invalidate every saved subscription).
 */

const PUBLIC_KEY_SETTING = "vapid_public_key";
const PRIVATE_KEY_SETTING = "vapid_private_key";
const SEND_TIMEOUT_MS = 10_000;

type VapidKeys = { publicKey: string; privateKey: string };

let cachedKeys: Promise<VapidKeys> | null = null;

async function loadOrCreateKeys(): Promise<VapidKeys> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate };

  const rows = await prisma.appSetting.findMany({
    where: { key: { in: [PUBLIC_KEY_SETTING, PRIVATE_KEY_SETTING] } },
  });
  const pub = rows.find((r) => r.key === PUBLIC_KEY_SETTING)?.value;
  const priv = rows.find((r) => r.key === PRIVATE_KEY_SETTING)?.value;
  if (pub && priv) return { publicKey: pub, privateKey: priv };

  const fresh = webpush.generateVAPIDKeys();
  // createMany would fail if another request raced us; write the pair only if
  // neither exists, then read back whatever won so every caller agrees.
  try {
    await prisma.$transaction([
      prisma.appSetting.create({ data: { key: PUBLIC_KEY_SETTING, value: fresh.publicKey } }),
      prisma.appSetting.create({ data: { key: PRIVATE_KEY_SETTING, value: fresh.privateKey } }),
    ]);
  } catch {
    // Another request created them first; fall through and read them.
  }
  const after = await prisma.appSetting.findMany({
    where: { key: { in: [PUBLIC_KEY_SETTING, PRIVATE_KEY_SETTING] } },
  });
  const p = after.find((r) => r.key === PUBLIC_KEY_SETTING)?.value;
  const k = after.find((r) => r.key === PRIVATE_KEY_SETTING)?.value;
  if (!p || !k) throw new Error("Could not load VAPID keys");
  return { publicKey: p, privateKey: k };
}

function getKeys(): Promise<VapidKeys> {
  if (!cachedKeys) {
    cachedKeys = loadOrCreateKeys().catch((err) => {
      cachedKeys = null; // retry next time instead of caching the failure
      throw err;
    });
  }
  return cachedKeys;
}

function vapidSubject(): string {
  return `mailto:${process.env.EMAIL_USER || "bookings@creator-city.com"}`;
}

/** The public VAPID key the browser needs for pushManager.subscribe(). */
export async function getVapidPublicKey(): Promise<string> {
  return (await getKeys()).publicKey;
}

export type PushMessage = { title: string; body: string; url?: string; tag?: string };

/**
 * Sends a notification to every saved device of the given barbers. Dead
 * subscriptions (404/410) are deleted. Never throws.
 */
export async function sendPushToBarbers(barberIds: string[], msg: PushMessage): Promise<void> {
  try {
    const ids = [...new Set(barberIds)].filter(Boolean);
    if (ids.length === 0) return;
    const subs = await prisma.pushSubscription.findMany({ where: { barberId: { in: ids } } });
    if (subs.length === 0) return;

    const keys = await getKeys();
    const payload = JSON.stringify({
      title: msg.title,
      body: msg.body,
      url: msg.url || "/dashboard",
      tag: msg.tag,
    });

    await Promise.all(
      subs.map(async (s) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload,
            {
              vapidDetails: { subject: vapidSubject(), publicKey: keys.publicKey, privateKey: keys.privateKey },
              timeout: SEND_TIMEOUT_MS,
              TTL: 60 * 60 * 24, // keep trying for a day if the phone is offline
              urgency: "high",
            }
          );
          await prisma.pushSubscription
            .update({ where: { id: s.id }, data: { lastUsedAt: new Date() } })
            .catch(() => {});
        } catch (err) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
          } else {
            console.error(`[push] send failed (status ${status ?? "n/a"}):`, (err as Error)?.message ?? err);
          }
        }
      })
    );
  } catch (err) {
    console.error("[push] sendPushToBarbers failed:", (err as Error)?.message ?? err);
  }
}
