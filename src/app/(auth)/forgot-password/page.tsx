import Link from "next/link";
import ForgotPasswordForm from "./ForgotPasswordForm";
import { requestPasswordReset } from "../actions";
import { getDict } from "@/lib/i18n";

export const metadata = {
  title: "Forgot Password — J's Finest",
};

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const auth = (await getDict()).auth;
  const t = auth.forgot;

  return (
    <div>
      <p className="font-sans text-xs tracking-[0.4em] text-green-300 mb-2 text-center">
        {t.eyebrow}
      </p>
      <h1 className="font-display text-4xl md:text-5xl text-gold-gradient mb-2 text-center">
        {t.title}
      </h1>
      <p className="font-sans text-sm text-white/60 text-center mb-8">{t.intro}</p>

      <ForgotPasswordForm action={requestPasswordReset} t={t} emailLabel={auth.labels.email} />

      <p className="font-sans text-xs text-white/50 text-center mt-6">
        <Link
          href="/login"
          className="text-gold-200 hover:text-gold-100 underline underline-offset-4"
        >
          {t.backToLogin}
        </Link>
      </p>
    </div>
  );
}
