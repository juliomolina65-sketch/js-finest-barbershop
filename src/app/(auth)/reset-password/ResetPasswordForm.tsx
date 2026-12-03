"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { Dict } from "@/lib/i18n";

type Props = {
  action: (formData: FormData) => Promise<{ ok: true } | { ok: false; error: string }>;
  token: string;
  t: Dict["auth"]["reset"];
  labels: Dict["auth"]["labels"];
};

const inputClass =
  "w-full bg-bg-card border border-gold-700/40 rounded-sm px-4 py-3 font-sans text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-green-400 transition";

export default function ResetPasswordForm({ action, token, t, labels }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await action(formData);
      if (!res.ok) setError(res.error);
      // On success the action signs the barber in and redirects to /dashboard.
    });
  }

  const linkDead = error === t.invalidLink;

  return (
    <form action={handleSubmit} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <label className="block">
        <span className="font-sans text-xs tracking-[0.25em] text-green-300 block mb-2">
          {t.newPassword.toUpperCase()} *
        </span>
        <input
          type="password"
          name="password"
          required
          minLength={8}
          autoComplete="new-password"
          className={inputClass}
        />
        <span className="font-sans text-xs text-white/50 mt-1 block">{labels.passwordHint}</span>
      </label>
      <label className="block">
        <span className="font-sans text-xs tracking-[0.25em] text-green-300 block mb-2">
          {labels.confirmPassword.toUpperCase()} *
        </span>
        <input
          type="password"
          name="confirm"
          required
          minLength={8}
          autoComplete="new-password"
          className={inputClass}
        />
      </label>
      {error && (
        <p className="font-sans text-sm text-pole-red bg-pole-red/10 border border-pole-red/40 rounded-sm px-4 py-3">
          {error}{" "}
          {linkDead && (
            <Link href="/forgot-password" className="underline underline-offset-4 text-gold-200">
              {t.requestNew}
            </Link>
          )}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="w-full inline-flex items-center justify-center px-8 py-4 text-sm tracking-[0.3em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition shadow-[0_0_30px_rgba(212,175,55,0.35)] disabled:opacity-60"
      >
        {isPending ? t.saving : t.save}
      </button>
    </form>
  );
}
