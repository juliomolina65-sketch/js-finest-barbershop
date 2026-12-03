"use client";

import { useState, useTransition } from "react";
import type { Dict } from "@/lib/i18n";

type Props = {
  action: (formData: FormData) => Promise<{ ok: true } | { ok: false; error: string }>;
  t: Dict["auth"]["forgot"];
  emailLabel: string;
};

export default function ForgotPasswordForm({ action, t, emailLabel }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await action(formData);
      if (res.ok) setSent(true);
      else setError(res.error);
    });
  }

  if (sent) {
    return (
      <p
        role="status"
        className="font-sans text-sm text-green-200 bg-green-400/10 border border-green-400/40 rounded-sm px-4 py-4 text-center leading-relaxed"
      >
        {t.sent}
      </p>
    );
  }

  return (
    <form action={handleSubmit} className="space-y-4">
      <label className="block">
        <span className="font-sans text-xs tracking-[0.25em] text-green-300 block mb-2">
          {emailLabel.toUpperCase()} *
        </span>
        <input
          type="email"
          name="email"
          required
          autoComplete="email"
          className="w-full bg-bg-card border border-gold-700/40 rounded-sm px-4 py-3 font-sans text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-green-400 transition"
        />
      </label>
      {error && (
        <p className="font-sans text-sm text-pole-red bg-pole-red/10 border border-pole-red/40 rounded-sm px-4 py-3">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="w-full inline-flex items-center justify-center px-8 py-4 text-sm tracking-[0.3em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition shadow-[0_0_30px_rgba(212,175,55,0.35)] disabled:opacity-60"
      >
        {isPending ? t.sending : t.send}
      </button>
    </form>
  );
}
