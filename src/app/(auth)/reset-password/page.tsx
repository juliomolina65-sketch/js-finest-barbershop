import Link from "next/link";
import ResetPasswordForm from "./ResetPasswordForm";
import { resetPassword } from "../actions";
import { checkResetToken } from "@/lib/passwordReset";
import { getDict } from "@/lib/i18n";

export const metadata = {
  title: "Reset Password — J's Finest",
  referrer: "no-referrer" as const,
};

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token: raw } = await searchParams;
  const token = typeof raw === "string" ? raw : "";
  const auth = (await getDict()).auth;
  const t = auth.reset;
  const status = await checkResetToken(token);

  if (!status.ok) {
    return (
      <div className="text-center">
        <p className="font-sans text-xs tracking-[0.4em] text-green-300 mb-2">{t.eyebrow}</p>
        <h1 className="font-display text-4xl md:text-5xl text-gold-gradient mb-4">
          {t.invalidTitle}
        </h1>
        <p className="font-sans text-sm text-white/70 max-w-sm mx-auto leading-relaxed mb-8">
          {t.invalidLink}
        </p>
        <Link
          href="/forgot-password"
          className="w-full inline-flex items-center justify-center px-8 py-4 text-sm tracking-[0.3em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition shadow-[0_0_30px_rgba(212,175,55,0.35)]"
        >
          {t.requestNew}
        </Link>
        <p className="font-sans text-xs text-white/50 mt-6">
          <Link
            href="/login"
            className="text-gold-200 hover:text-gold-100 underline underline-offset-4"
          >
            {auth.forgot.backToLogin}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="font-sans text-xs tracking-[0.4em] text-green-300 mb-2 text-center">
        {t.eyebrow}
      </p>
      <h1 className="font-display text-4xl md:text-5xl text-gold-gradient mb-2 text-center">
        {t.title}
      </h1>
      <p className="font-sans text-sm text-white/60 text-center mb-8">{t.intro}</p>

      <ResetPasswordForm
        action={resetPassword}
        token={token}
        t={t}
        labels={auth.labels}
      />
    </div>
  );
}
