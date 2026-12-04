import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import { getDict, getLocale } from "@/lib/i18n";
import { SHOP_TZ } from "@/lib/rewards-shared";
import { cancelState, findAppointmentByToken, fmtTime, serviceName } from "@/lib/appointment-emails";
import { cancelMyAppointment } from "./actions";
import CancelButton from "./CancelButton";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Cancel appointment — J's Finest Barbershop",
  robots: { index: false, follow: false },
};

const SHOP_PHONE = "tel:+19453609937";

/**
 * /cancel/<token> — the link in the customer's confirmation email. Opening it
 * only SHOWS the appointment; cancelling takes a button press (a POST), so
 * email link scanners can't cancel anything.
 */
export default async function CancelPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const [locale, dict] = await Promise.all([getLocale(), getDict()]);
  const t = dict.cancel;

  const appt = await findAppointmentByToken(token);
  const state = appt ? cancelState(appt) : null;

  let details: [string, string][] = [];
  if (appt) {
    const day = appt.startAt.toLocaleDateString(locale === "es" ? "es-MX" : "en-US", {
      timeZone: SHOP_TZ,
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    details = [
      [t.date, day],
      [t.time, fmtTime(appt.startAt, locale)],
      [t.barber, appt.claimedBy?.name ?? appt.preferredBarber?.name ?? t.firstAvailable],
      [t.service, serviceName(appt.service, locale)],
    ];
  }

  let heading: string = t.heading;
  let body: string = t.body;
  if (!appt) {
    heading = t.notFoundHeading;
    body = t.notFoundBody;
  } else if (state === "cancelled") {
    heading = sp.done ? t.doneHeading : t.alreadyHeading;
    body = sp.done ? t.doneBody : t.alreadyBody;
  } else if (state === "past" || state === "closed") {
    heading = t.pastHeading;
    body = t.pastBody;
  }

  const primaryBtn =
    "w-full inline-flex items-center justify-center px-6 py-4 text-sm tracking-[0.25em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition";
  const outlineBtn =
    "w-full inline-flex items-center justify-center px-6 py-3 text-xs tracking-[0.25em] font-semibold border border-green-400/70 text-green-100 rounded-sm hover:bg-green-400/10 hover:border-green-300 transition";

  return (
    <main className="relative min-h-screen flex flex-col">
      <SiteHeader />

      <section className="hero-glow relative overflow-hidden flex-1">
        <div className="max-w-md mx-auto px-4 sm:px-6 py-12 md:py-20 text-center">
          <p className="font-sans text-xs tracking-[0.4em] text-green-300 mb-3">{t.eyebrow}</p>
          <h1 className="font-display text-3xl md:text-4xl text-gold-gradient mb-4">{heading}</h1>
          <p className="font-sans text-base text-white/80 mb-8">{body}</p>

          {sp.error && state === "active" && (
            <p role="alert" className="font-sans text-sm text-red-300 border border-red-400/40 bg-red-500/10 rounded-sm px-4 py-3 mb-6">
              {t.error}
            </p>
          )}

          {appt && (
            <div
              className={`bg-bg-card border border-gold-700/30 rounded-sm p-5 md:p-6 text-left space-y-4 mb-8 ${
                state === "cancelled" ? "opacity-60" : ""
              }`}
            >
              {details.map(([label, value]) => (
                <div key={label}>
                  <p className="font-sans text-[10px] tracking-[0.3em] text-green-300 mb-1">{label}</p>
                  <p className={`font-sans text-base text-white ${state === "cancelled" ? "line-through" : ""}`}>{value}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-3">
            {state === "active" && appt ? (
              <>
                <form action={cancelMyAppointment}>
                  <input type="hidden" name="token" value={appt.cancelToken} />
                  <CancelButton label={t.confirmButton} busyLabel={t.cancelling} />
                </form>
                <Link href={`/book/confirmed/${appt.cancelToken}`} className={outlineBtn}>
                  {t.keep}
                </Link>
              </>
            ) : (
              <>
                <Link href="/book" className={primaryBtn}>
                  {t.bookAgain}
                </Link>
                {(state === "past" || state === "closed") && (
                  <a href={SHOP_PHONE} className={outlineBtn}>
                    {t.callShop}
                  </a>
                )}
                <Link href="/" className={outlineBtn}>
                  {t.home}
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <footer className="border-t border-gold-700/30 bg-black">
        <div className="max-w-7xl mx-auto px-6 py-8 text-center">
          <p className="font-display text-lg tracking-wider">
            <span className="text-logo-mark">J&apos;S FINEST</span>{" "}
            <span className="text-gold-gradient">BARBERSHOP</span>
          </p>
          <p className="font-sans text-xs text-white/50 mt-2">4329 Gus Thomasson Rd, Mesquite, TX 75150</p>
        </div>
      </footer>
    </main>
  );
}
