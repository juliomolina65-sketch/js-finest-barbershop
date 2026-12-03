"use client";

import { useState, useTransition } from "react";
import type { RewardsDict } from "@/lib/i18n-rewards";
import { getMyCard, type GetCardResult } from "./actions";

export default function RewardsForm({ t, refCode }: { t: RewardsDict["rewardsPage"]; refCode: string | null }) {
  const [result, setResult] = useState<GetCardResult | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit(fd: FormData) {
    setResult(null);
    startTransition(async () => {
      const res = await getMyCard({
        name: String(fd.get("name") ?? ""),
        phone: String(fd.get("phone") ?? ""),
        email: String(fd.get("email") ?? ""),
        ref: refCode,
      });
      setResult(res);
    });
  }

  if (result?.ok && result.kind === "created") {
    return (
      <div className="text-center space-y-4" role="status">
        <div className="text-5xl" aria-hidden>🎉</div>
        <h2 className="font-display text-2xl text-gold-100">{t.createdHeading}</h2>
        <p className="font-sans text-sm text-white/70">{t.createdBody}</p>
        <a
          href={result.url}
          className="w-full inline-flex items-center justify-center px-8 py-4 text-sm tracking-[0.3em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition shadow-[0_0_30px_rgba(212,175,55,0.35)]"
        >
          {t.open}
        </a>
      </div>
    );
  }
  if (result?.ok && result.kind === "existing") {
    return (
      <div className="text-center space-y-4" role="status">
        <div className="text-5xl" aria-hidden>📬</div>
        <h2 className="font-display text-2xl text-gold-100">{t.existingHeading}</h2>
        <p className="font-sans text-sm text-white/75">{result.emailed ? t.existingEmailed : t.existingNoEmail}</p>
      </div>
    );
  }

  return (
    <form action={submit} className="space-y-4">
      {refCode && (
        <p className="font-sans text-sm text-green-100 bg-green-400/10 border border-green-400/40 rounded-sm px-4 py-3">
          {t.referred}
        </p>
      )}
      <Field name="name" label={t.name} autoComplete="name" />
      <Field name="phone" label={t.phone} type="tel" autoComplete="tel" />
      <Field name="email" label={t.email} type="email" autoComplete="email" hint={t.emailHelp} />
      {result && !result.ok && (
        <p className="font-sans text-sm text-pole-red bg-pole-red/10 border border-pole-red/40 rounded-sm px-4 py-3" role="alert">
          {result.error}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="w-full inline-flex items-center justify-center px-8 py-4 text-sm tracking-[0.3em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition shadow-[0_0_30px_rgba(212,175,55,0.35)] disabled:opacity-60"
      >
        {isPending ? t.submitting : t.submit}
      </button>
    </form>
  );
}

function Field({
  name,
  label,
  type = "text",
  autoComplete,
  hint,
}: {
  name: string;
  label: string;
  type?: string;
  autoComplete?: string;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="font-sans text-xs tracking-[0.25em] text-green-300 block mb-2">{label}</span>
      <input
        name={name}
        type={type}
        required
        autoComplete={autoComplete}
        maxLength={type === "email" ? 200 : 80}
        className="w-full bg-bg-card border border-gold-700/40 rounded-sm px-4 py-3 font-sans text-base text-white placeholder:text-white/30 focus:outline-none focus:border-green-400 transition"
      />
      {hint && <span className="font-sans text-xs text-white/50 mt-1 block">{hint}</span>}
    </label>
  );
}
