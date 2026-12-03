/**
 * "Forgot password?" for barbers. Server-only (uses prisma + email).
 *
 * The emailed token is 32 random bytes (base64url). Only its SHA-256 hash is
 * stored, so a leaked database can't be used to reset anyone's password.
 * Tokens last 1 hour and work once. Max 3 requests per barber per hour.
 */
import { createHash, randomBytes } from "crypto";
import { prisma } from "./db";
import { bookingEmailHtml, sendEmail } from "./email";

const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_REQUESTS_PER_HOUR = 3;
const SITE_URL = (process.env.SITE_URL || "https://www.js-finestbarbershop.com").replace(/\/$/, "");

export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates a reset token for the barber with this email (if any) and emails the
 * link. Silently does nothing for unknown/inactive emails or when the barber
 * already asked 3 times in the last hour, so callers can't learn anything.
 */
export async function sendPasswordResetEmail(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  if (!email) return;

  // Emails are stored lowercased by signup/profile, but match case-insensitively
  // anyway in case an older row has capitals.
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Barber" WHERE lower("email") = ${email} AND "isActive" = 1 LIMIT 1`;
  const barberId = rows[0]?.id;
  if (!barberId) return;
  const barber = await prisma.barber.findUnique({ where: { id: barberId } });
  if (!barber || !barber.isActive) return;

  const now = Date.now();
  const recent = await prisma.passwordResetToken.count({
    where: { barberId: barber.id, createdAt: { gt: new Date(now - TOKEN_TTL_MS) } },
  });
  if (recent >= MAX_REQUESTS_PER_HOUR) {
    console.log(`[password-reset] rate limit hit for barber ${barber.id}, skipped`);
    return;
  }

  // Housekeeping: drop this barber's long-expired tokens.
  await prisma.passwordResetToken.deleteMany({
    where: { barberId: barber.id, expiresAt: { lt: new Date(now - 24 * TOKEN_TTL_MS) } },
  });

  const token = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: {
      barberId: barber.id,
      tokenHash: hashResetToken(token),
      expiresAt: new Date(now + TOKEN_TTL_MS),
    },
  });

  const url = `${SITE_URL}/reset-password?token=${encodeURIComponent(token)}`;
  if (process.env.NODE_ENV !== "production") {
    console.log(`[password-reset] dev only, reset link for ${barber.email}: ${url}`);
  }

  const note = "This link works for 1 hour. If you didn't ask for this, ignore this email.";
  await sendEmail(
    barber.email,
    "Reset your J's Finest password",
    `Hi ${barber.name},\n\nTap the link below to set a new password for your J's Finest barber account:\n${url}\n\n${note}`,
    bookingEmailHtml({
      heading: "Reset your password",
      rows: [["Account", barber.email]],
      note,
      buttonText: "Reset password",
      buttonUrl: url,
    })
  );
}

export type ResetTokenStatus =
  | { ok: true; tokenId: string; barberId: string }
  | { ok: false };

/** Checks a token from a reset link: exists, not used, not expired, barber active. */
export async function checkResetToken(token: string): Promise<ResetTokenStatus> {
  if (!token || token.length > 200) return { ok: false };
  const row = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashResetToken(token) },
    include: { barber: { select: { isActive: true } } },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() <= Date.now() || !row.barber.isActive) {
    return { ok: false };
  }
  return { ok: true, tokenId: row.id, barberId: row.barberId };
}

/**
 * Sets the new password and burns the token. Returns false if the token was
 * already used (e.g. two tabs submitting at once).
 */
export async function redeemResetToken(
  tokenId: string,
  barberId: string,
  passwordHash: string
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // Claim the token atomically: only one request can flip usedAt from null.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: tokenId, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) return false;
    await tx.barber.update({ where: { id: barberId }, data: { passwordHash } });
    await tx.passwordResetToken.deleteMany({ where: { barberId, id: { not: tokenId } } });
    return true;
  });
}
