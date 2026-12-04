/**
 * Customer-facing appointment emails (booking confirmation, "your barber is",
 * cancellation) and the customer's own cancel-by-link. SERVER ONLY: uses the
 * database, email and web-push. Never import this from a "use client" file.
 *
 * Every send here is best-effort: a failed email never fails a booking, a
 * claim or a cancellation.
 */
import { prisma } from "./db";
import { sendEmail, bookingEmailHtml } from "./email";
import { sendPushToBarbers } from "./push";
import { messages, type Locale } from "./i18n";
import { isPlaceholderEmail, SHOP_TZ } from "./rewards-shared";
import { cardUrl, getOrCreateCardForCustomer } from "./rewards";

const SITE_URL = (process.env.SITE_URL || "https://www.js-finestbarbershop.com").replace(/\/$/, "");
export const SHOP_ADDRESS = "4329 Gus Thomasson Rd, Mesquite, TX 75150";

export function asLocale(v: unknown): Locale {
  return v === "es" ? "es" : "en";
}

/** Real customer address (not a walk-in / phone-only placeholder). */
function canEmail(email: string | null | undefined): email is string {
  if (!email || !email.includes("@")) return false;
  const e = email.toLowerCase();
  return !isPlaceholderEmail(e) && !e.endsWith("@jsfinest.local");
}

// ---------------------------------------------------------------- formatting

/** "Fri, Dec 5" / "vie, 5 dic" in shop time. */
export function fmtDay(d: Date, locale: Locale): string {
  return d.toLocaleDateString(locale === "es" ? "es-MX" : "en-US", {
    timeZone: SHOP_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** "3:00 PM" / "3:00 p.m." in shop time. */
export function fmtTime(d: Date, locale: Locale): string {
  return d.toLocaleTimeString(locale === "es" ? "es-MX" : "en-US", {
    timeZone: SHOP_TZ,
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Barber-facing "Fri, Dec 5, 3:00 PM" (same format as the new-booking alerts). */
function fmtWhenForBarber(d: Date): string {
  return d.toLocaleString("en-US", {
    timeZone: SHOP_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function priceText(s: { priceCents: number; maxPriceCents: number | null }): string {
  const lo = `$${(s.priceCents / 100).toFixed(0)}`;
  return s.maxPriceCents && s.maxPriceCents > s.priceCents ? `${lo}–$${(s.maxPriceCents / 100).toFixed(0)}` : lo;
}

/** Service name in the reader's language (falls back to the DB name). */
export function serviceName(s: { slug: string; name: string }, locale: Locale): string {
  const catalog = messages[locale].landing.serviceCatalog as Record<string, { name: string } | undefined>;
  return catalog[s.slug]?.name ?? s.name;
}

const S = {
  en: {
    bookedSubject: "Your J's Finest appointment is booked ✂️",
    bookedHeading: (first: string) => `You're booked, ${first}!`,
    date: "Date",
    time: "Time",
    central: "Central",
    barber: "Barber",
    firstAvailable: "First available barber",
    service: "Service",
    address: "Address",
    payAtChair: "Pay at the chair.",
    pendingNote: "A barber will claim your appointment soon — we'll email you their name.",
    directNote: "See you soon!",
    cancelHint: "Can't make it? Please cancel so someone else can take the chair.",
    rewardsNote:
      "🎟️ Your rewards card is ready: every cut = 1 stamp, your 5th cut is 50% OFF and your 10th is FREE. The card link is private — don't share it.",
    viewButton: "View or cancel appointment",
    cancelLink: "Cancel appointment",
    rewardsLink: "Open my rewards card",
    assignedSubject: (name: string) => `Your barber is ${name} ✂️`,
    assignedHeading: (name: string) => `Your barber is ${name}`,
    assignedNote: "Your appointment is confirmed. See you at the shop!",
    cancelledSubject: "Your J's Finest appointment is cancelled",
    cancelledHeading: "Your appointment is cancelled",
    cancelledNote: "Thanks for letting us know. Whenever you're ready, book a new time.",
    bookAgain: "Book again",
  },
  es: {
    bookedSubject: "Tu cita en J's Finest está reservada ✂️",
    bookedHeading: (first: string) => `¡Listo, ${first}! Tu cita está reservada`,
    date: "Fecha",
    time: "Hora",
    central: "hora del Centro",
    barber: "Barbero",
    firstAvailable: "Primer barbero disponible",
    service: "Servicio",
    address: "Dirección",
    payAtChair: "Pagas en la silla.",
    pendingNote: "Un barbero tomará tu cita pronto — te enviaremos su nombre por correo.",
    directNote: "¡Nos vemos pronto!",
    cancelHint: "¿No puedes venir? Cancela para que alguien más pueda tomar la silla.",
    rewardsNote:
      "🎟️ Tu tarjeta de recompensas está lista: cada corte = 1 sello, tu 5.º corte es 50% de descuento y el 10.º es GRATIS. El enlace de la tarjeta es privado — no lo compartas.",
    viewButton: "Ver o cancelar cita",
    cancelLink: "Cancelar cita",
    rewardsLink: "Abrir mi tarjeta de recompensas",
    assignedSubject: (name: string) => `Tu barbero es ${name} ✂️`,
    assignedHeading: (name: string) => `Tu barbero es ${name}`,
    assignedNote: "Tu cita está confirmada. ¡Nos vemos en la barbería!",
    cancelledSubject: "Tu cita en J's Finest fue cancelada",
    cancelledHeading: "Tu cita fue cancelada",
    cancelledNote: "Gracias por avisarnos. Cuando quieras, reserva una nueva hora.",
    bookAgain: "Reservar de nuevo",
  },
} as const;

// ---------------------------------------------------------------- loading

const apptInclude = {
  service: true,
  customer: true,
  preferredBarber: { select: { id: true, name: true, email: true, isActive: true } },
  claimedBy: { select: { id: true, name: true, email: true, isActive: true } },
} as const;

export async function findAppointmentByToken(token: unknown) {
  if (typeof token !== "string" || token.length < 10 || token.length > 64) return null;
  return prisma.appointment.findUnique({ where: { cancelToken: token }, include: apptInclude });
}

type ApptFull = NonNullable<Awaited<ReturnType<typeof findAppointmentByToken>>>;

function barberDisplay(appt: ApptFull, locale: Locale): string {
  return appt.claimedBy?.name ?? appt.preferredBarber?.name ?? S[locale].firstAvailable;
}

function detailRows(appt: ApptFull, locale: Locale, withPrice: boolean): [string, string][] {
  const t = S[locale];
  const svc = serviceName(appt.service, locale);
  return [
    [t.date, fmtDay(appt.startAt, locale)],
    [t.time, `${fmtTime(appt.startAt, locale)} (${t.central})`],
    [t.barber, barberDisplay(appt, locale)],
    [t.service, withPrice ? `${svc} · ${priceText(appt.service)}` : svc],
    [t.address, SHOP_ADDRESS],
  ];
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const rowsText = (rows: [string, string][]) => rows.map(([k, v]) => `${k}: ${v}`).join("\n");

// ---------------------------------------------------------------- emails

/**
 * Booking confirmation for the customer, sent right after a booking. Also
 * makes the customer's rewards card if they don't have one yet (the booking
 * created it) and puts its link in the same email. Never throws.
 */
export async function sendBookingConfirmationEmail(
  appointmentId: string,
  opts: { refCode?: string | null } = {}
): Promise<boolean> {
  try {
    const appt = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: apptInclude });
    if (!appt || !canEmail(appt.customer.email)) return false;
    const locale = asLocale(appt.locale);
    const t = S[locale];

    // Rewards card: link only a card this booking created (an older card's
    // link is emailed separately by the rewards flow).
    let card: { id: string; url: string } | null = null;
    try {
      const res = await getOrCreateCardForCustomer(appt.customer, opts.refCode ?? null);
      if (res.created) card = { id: res.card.id, url: await cardUrl(res.card.token) };
    } catch (err) {
      console.error("[booking-email] rewards card failed:", (err as Error)?.message ?? err);
    }

    const viewUrl = `${SITE_URL}/book/confirmed/${appt.cancelToken}`;
    const cancelUrl = `${SITE_URL}/cancel/${appt.cancelToken}`;
    const rows = detailRows(appt, locale, true);
    const isPending = !appt.claimedById;
    const note = [isPending ? t.pendingNote : t.directNote, t.payAtChair, t.cancelHint, card ? t.rewardsNote : ""]
      .filter(Boolean)
      .join(" ");
    const heading = t.bookedHeading(firstName(appt.customer.name));
    const links: { text: string; url: string }[] = [{ text: t.cancelLink, url: cancelUrl }];
    if (card) links.push({ text: t.rewardsLink, url: card.url });

    const text =
      `${heading}\n\n${rowsText(rows)}\n\n${note}\n\n` +
      `${t.viewButton}: ${viewUrl}\n${t.cancelLink}: ${cancelUrl}\n` +
      (card ? `${t.rewardsLink}: ${card.url}\n` : "");
    const html = bookingEmailHtml({ heading, rows, note, buttonText: t.viewButton, buttonUrl: viewUrl, links });

    const ok = await sendEmail(appt.customer.email, t.bookedSubject, text, html);
    // The card link went out in this email: don't send the separate card email too.
    if (ok && card) {
      await prisma.rewardCard.update({ where: { id: card.id }, data: { linkEmailedAt: new Date() } }).catch(() => {});
    }
    return ok;
  } catch (err) {
    console.error("[booking-email] confirmation failed:", (err as Error)?.message ?? err);
    return false;
  }
}

/** "Your barber is <name>" after a barber claims an "Anyone available" booking. Never throws. */
export async function sendBarberAssignedEmail(appointmentId: string): Promise<boolean> {
  try {
    const appt = await prisma.appointment.findUnique({ where: { id: appointmentId }, include: apptInclude });
    if (!appt || !appt.claimedBy || !canEmail(appt.customer.email)) return false;
    if (appt.startAt.getTime() <= Date.now()) return false;
    const locale = asLocale(appt.locale);
    const t = S[locale];
    const name = appt.claimedBy.name;
    const viewUrl = `${SITE_URL}/book/confirmed/${appt.cancelToken}`;
    const cancelUrl = `${SITE_URL}/cancel/${appt.cancelToken}`;
    const rows = detailRows(appt, locale, false);
    const heading = t.assignedHeading(name);
    const text = `${heading}\n\n${rowsText(rows)}\n\n${t.assignedNote}\n\n${t.viewButton}: ${viewUrl}\n${t.cancelLink}: ${cancelUrl}\n`;
    const html = bookingEmailHtml({
      heading,
      rows,
      note: t.assignedNote,
      buttonText: t.viewButton,
      buttonUrl: viewUrl,
      links: [{ text: t.cancelLink, url: cancelUrl }],
    });
    return await sendEmail(appt.customer.email, t.assignedSubject(name), text, html);
  } catch (err) {
    console.error("[booking-email] barber-assigned failed:", (err as Error)?.message ?? err);
    return false;
  }
}

// ---------------------------------------------------------------- cancel

export type CancelState = "active" | "cancelled" | "past" | "closed";

/** Whether the customer can still cancel online: only before the start time. */
export function cancelState(appt: { status: string; startAt: Date }): CancelState {
  if (appt.status === "CANCELLED") return "cancelled";
  if (appt.status !== "PENDING" && appt.status !== "CONFIRMED") return "closed";
  if (appt.startAt.getTime() <= Date.now()) return "past";
  return "active";
}

export type CustomerCancelResult = { ok: true } | { ok: false; reason: "not_found" | Exclude<CancelState, "active"> };

/**
 * The customer cancels their own appointment from the emailed link. Only a
 * POST (server action) gets here — opening the link never cancels. Frees the
 * slot (availability only counts PENDING/CONFIRMED), tells the assigned
 * barber, and emails the customer a short confirmation.
 */
export async function cancelAppointmentByCustomer(token: string, locale: Locale): Promise<CustomerCancelResult> {
  const appt = await findAppointmentByToken(token);
  if (!appt) return { ok: false, reason: "not_found" };
  const state = cancelState(appt);
  if (state !== "active") return { ok: false, reason: state };

  // Conditional update so a double-click or a race with a barber can't cancel twice.
  const res = await prisma.appointment.updateMany({
    where: { id: appt.id, status: { in: ["PENDING", "CONFIRMED"] }, startAt: { gt: new Date() } },
    data: { status: "CANCELLED" },
  });
  if (res.count === 0) {
    const fresh = await findAppointmentByToken(token);
    return { ok: false, reason: fresh ? (cancelState(fresh) as Exclude<CancelState, "active">) : "not_found" };
  }

  await Promise.all([notifyBarberOfCancel(appt), sendCancelledEmail(appt, locale)]);
  return { ok: true };
}

/** Email + push to the assigned barber (claimed, else the one picked). Unclaimed "anyone" bookings: nobody. */
async function notifyBarberOfCancel(appt: ApptFull): Promise<void> {
  try {
    const barber = appt.claimedBy ?? appt.preferredBarber;
    if (!barber || !barber.isActive) return;
    const when = fmtWhenForBarber(appt.startAt);
    const line = `${appt.customer.name}, ${appt.service.name}, ${when}`;
    const subject = `❌ Cancelled: ${line}`;
    const text = `The customer cancelled their appointment. The time slot is open again.\n\nCustomer: ${appt.customer.name}\nService: ${appt.service.name}\nWhen: ${when}\n\nYour dashboard: ${SITE_URL}/dashboard`;
    const html = bookingEmailHtml({
      heading: "Appointment cancelled",
      rows: [
        ["Customer", appt.customer.name],
        ["Service", appt.service.name],
        ["When", when],
      ],
      note: "The customer cancelled. The time slot is open again.",
      buttonText: "Open my dashboard",
      buttonUrl: `${SITE_URL}/dashboard`,
    });
    const email = (barber.email || "").trim().toLowerCase();
    await Promise.all([
      email.includes("@") ? sendEmail(email, subject, text, html) : Promise.resolve(false),
      sendPushToBarbers([barber.id], { title: "❌ Cancelled", body: line, url: "/dashboard" }),
    ]);
  } catch (err) {
    console.error("[cancel] barber notify failed:", (err as Error)?.message ?? err);
  }
}

async function sendCancelledEmail(appt: ApptFull, locale: Locale): Promise<boolean> {
  try {
    if (!canEmail(appt.customer.email)) return false;
    const t = S[locale];
    const rows = detailRows(appt, locale, false).filter(([k]) => k !== t.address);
    const bookUrl = `${SITE_URL}/book`;
    const text = `${t.cancelledHeading}\n\n${rowsText(rows)}\n\n${t.cancelledNote}\n\n${t.bookAgain}: ${bookUrl}\n`;
    const html = bookingEmailHtml({
      heading: t.cancelledHeading,
      rows,
      note: t.cancelledNote,
      buttonText: t.bookAgain,
      buttonUrl: bookUrl,
    });
    return await sendEmail(appt.customer.email, t.cancelledSubject, text, html);
  } catch (err) {
    console.error("[cancel] customer email failed:", (err as Error)?.message ?? err);
    return false;
  }
}
