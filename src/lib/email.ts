/**
 * Emails to barbers (new bookings). Sends through the shop's Gmail with
 * nodemailer over SMTP, so there's no paid service.
 *
 * Needs two env vars (Railway → Variables):
 *   EMAIL_USER          the Gmail address that sends, e.g. jsfinestbarbershopmesquite@gmail.com
 *   EMAIL_APP_PASSWORD  a Google "App password" for that account (16 letters,
 *                       Google Account → Security → 2-Step Verification → App passwords)
 * Optional:
 *   EMAIL_FROM_NAME     display name, default "J's Finest Barbershop"
 * Without them nothing is sent and the booking still goes through.
 */
import nodemailer from "nodemailer";

let transporter: nodemailer.Transporter | null = null;

export function emailConfigured(): boolean {
  return Boolean(process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD);
}

function getTransporter(): nodemailer.Transporter | null {
  if (!emailConfigured()) return null;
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

/** Simple branded HTML email: black + gold, one button. */
export function bookingEmailHtml(opts: {
  heading: string;
  rows: [string, string][];
  note?: string;
  buttonText: string;
  buttonUrl: string;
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
</table>
<div style="color:#6b7280;font-size:12px;padding:14px">4329 Gus Thomasson Rd, Mesquite, TX 75150</div>
</td></tr></table></body></html>`;
}
