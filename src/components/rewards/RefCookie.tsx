"use client";

import { useEffect } from "react";

/** Remembers a ?ref= invite code for 30 days so a booking made later still credits the friend. */
export default function RefCookie({ code }: { code: string | null }) {
  useEffect(() => {
    if (!code || !/^[A-Za-z0-9]{4,12}$/.test(code)) return;
    document.cookie = `jsf_ref=${code.toUpperCase()}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
  }, [code]);
  return null;
}
