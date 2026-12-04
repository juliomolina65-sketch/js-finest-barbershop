/**
 * Emails to barbers (new bookings).
 *
 * Railway's Hobby plan blocks outbound SMTP (ports 465/587), so sending goes over
 * HTTPS. First choice: Resend (same account as Creator City):
 *   RESEND_API_KEY    the Resend key (copy it from the Creator City service)
 *   MAIL_FROM         a sender on a domain verified in Resend, e.g. "Creator City <hello@creatorcity.app>"
 *                     (only the address part is used; the name shown is EMAIL_FROM_NAME)
 *   EMAIL_USER        optional: replies from barbers go here
 * Second choice: Brevo's HTTPS email API (free tier: 300 emails/day):
 *   BREVO_API_KEY     Brevo → SMTP & API → API keys
 *   EMAIL_USER        the sender address (must be a verified sender in Brevo)
 *   EMAIL_FROM_NAME   display name, default "J's Finest Barbershop"
 * Fallback when BREVO_API_KEY isn't set: Gmail SMTP with EMAIL_USER +
 * EMAIL_APP_PASSWORD (works only where SMTP isn't blocked, e.g. Railway Pro).
 * Without either, nothing is sent and the booking still goes through.
 */
import nodemailer from "nodemailer";

let transporter: nodemailer.Transporter | null = null;

function resendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);
}

function brevoConfigured(): boolean {
  return Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_USER);
}

function smtpConfigured(): boolean {
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD);
}

export function emailConfigured(): boolean {
  return resendConfigured() || brevoConfigured() || smtpConfigured();
}

/** Resend transactional email over HTTPS. */
async function sendViaResend(to: string, subject: string, text: string, html: string): Promise<boolean> {
  const raw = process.env.MAIL_FROM || "";
  const address = (raw.match(/<([^>]+)>/)?.[1] || raw).trim();
  const name = (process.env.EMAIL_FROM_NAME || "J's Finest Barbershop").replace(/"/g, "");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: `${name} <${address}>`,
      to: [to],
      subject,
      text,
      html,
      ...(process.env.EMAIL_USER ? { reply_to: process.env.EMAIL_USER } : {}),
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    console.error(`[email] Resend ${res.status} sending to ${to}:`, await res.text());
    return false;
  }
  return true;
}

/** Brevo transactional email over HTTPS. */
async function sendViaBrevo(to: string, subject: string, text: string, html: string): Promise<boolean> {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": process.env.BREVO_API_KEY as string,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: process.env.EMAIL_FROM_NAME || "J's Finest Barbershop", email: process.env.EMAIL_USER },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    console.error(`[email] Brevo ${res.status} sending to ${to}:`, await res.text());
    return false;
  }
  return true;
}

function getTransporter(): nodemailer.Transporter | null {
  if (!smtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: process.env.EMAIL_USER,
        // Google shows app passwords with spaces; SMTP wants them without.
        pass: (process.env.EMAIL_APP_PASSWORD || "").replace(/\s+/g, ""),
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    });
  }
  return transporter;
}

/** Sends one email. Never throws: a failed email must not break a booking. */
export async function sendEmail(to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (resendConfigured()) {
    try {
      return await sendViaResend(to, subject, text, html);
    } catch (err) {
      console.error(`[email] Resend failed sending to ${to}:`, err);
      return false;
    }
  }
  if (brevoConfigured()) {
    try {
      return await sendViaBrevo(to, subject, text, html);
    } catch (err) {
      console.error(`[email] Brevo failed sending to ${to}:`, err);
      return false;
    }
  }
  const t = getTransporter();
  if (!t) {
    console.log(`[email] not configured, skipped email to ${to}: ${subject}`);
    return false;
  }
  try {
    const name = process.env.EMAIL_FROM_NAME || "J's Finest Barbershop";
    await t.sendMail({
      from: `"${name}" <${process.env.EMAIL_USER}>`,
      to,
      subject,
      text,
      html,
    });
    return true;
  } catch (err) {
    console.error(`[email] failed sending to ${to}:`, err);
    return false;
  }
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Simple branded HTML email: black + gold, one button. Optional `links` are
 * shown as plain text links under the button (e.g. "Cancel appointment").
 */
export function bookingEmailHtml(opts: {
  heading: string;
  rows: [string, string][];
  note?: string;
  buttonText: string;
  buttonUrl: string;
  links?: { text: string; url: string }[];
}): string {
  const rows = opts.rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#9ca3af;font-size:14px;white-space:nowrap">${esc(k)}</td>` +
        `<td style="padding:6px 0;color:#ffffff;font-size:15px;font-weight:600">${esc(v)}</td></tr>`
    )
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#0b0b0b;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0b0b;padding:24px 0">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#141414;border:1px solid #2a2a2a;border-radius:12px;padding:28px">
<tr><td style="color:#22c55e;font-size:12px;letter-spacing:2px;font-weight:700">J'S FINEST BARBERSHOP</td></tr>
<tr><td style="color:#d4af37;font-size:22px;font-weight:700;padding:8px 0 16px">${esc(opts.heading)}</td></tr>
<tr><td><table role="presentation" cellpadding="0" cellspacing="0">${rows}</table></td></tr>
${opts.note ? `<tr><td style="color:#d1d5db;font-size:14px;padding:16px 0 0">${esc(opts.note)}</td></tr>` : ""}
<tr><td style="padding:24px 0 4px"><a href="${esc(opts.buttonUrl)}" style="display:inline-block;background:#d4af37;color:#000000;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:8px">${esc(opts.buttonText)}</a></td></tr>
${(opts.links ?? [])
  .map(
    (l) =>
      `<tr><td style="padding:12px 0 0"><a href="${esc(l.url)}" style="color:#d4af37;font-size:14px;text-decoration:underline">${esc(l.text)}</a></td></tr>`
  )
  .join("")}
</table>
<div style="color:#6b7280;font-size:12px;padding:14px">4329 Gus Thomasson Rd, Mesquite, TX 75150</div>
</td></tr></table></body></html>`;
}
