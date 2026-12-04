"use client";

import { useFormStatus } from "react-dom";

/** Submit button for the cancel form; shows a busy label while it runs. */
export default function CancelButton({ label, busyLabel }: { label: string; busyLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full inline-flex items-center justify-center px-6 py-4 text-sm tracking-[0.25em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 disabled:opacity-60 disabled:cursor-wait transition"
    >
      {pending ? busyLabel : label}
    </button>
  );
}
