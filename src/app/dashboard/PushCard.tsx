"use client";

import { useEffect, useRef, useState } from "react";
import {
  getPushPublicKey,
  removePushSubscription,
  savePushSubscription,
  sendTestPush,
} from "./push-actions";

/** Strings come from the server dict (i18n.ts can't be imported on the client). */
export type PushCardText = {
  heading: string;
  body: string;
  turnOn: string;
  working: string;
  on: string;
  sendTest: string;
  testSent: string;
  turnOff: string;
  hide: string;
  notNow: string;
  iosHeading: string;
  iosSteps: string;
  iosOld: string;
  denied: string;
  unsupported: string;
  error: string;
};

// Per-phone "hide this card" memory. "on" = hidden for good once alerts are on;
// a number = "not now" until that time (then we ask again).
const HIDE_KEY = "jsf-push-card-hidden";
const NOT_NOW_MS = 7 * 24 * 60 * 60 * 1000;

function readHidden(): string | null {
  try {
    return localStorage.getItem(HIDE_KEY);
  } catch {
    return null;
  }
}

function writeHidden(v: string) {
  try {
    localStorage.setItem(HIDE_KEY, v);
  } catch {
    /* storage blocked: the card just stays hidden for this visit */
  }
}

type Status = "loading" | "unsupported" | "ios-install" | "ios-old" | "denied" | "off" | "on";

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64url.length % 4)) % 4);
  const raw = atob((b64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesToBase64Url(buf: ArrayBuffer | null | undefined): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function isIOS(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac; touch points give it away.
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function toPlainSub(sub: PushSubscription) {
  const json = sub.toJSON();
  return {
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  };
}

export default function PushCard({ t }: { t: PushCardText }) {
  const [status, setStatus] = useState<Status>("loading");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setHidden(readHidden());
    (async () => {
      const ios = isIOS();
      if (ios && !isStandalone()) return setStatus("ios-install");
      if (!pushSupported()) return setStatus(ios ? "ios-old" : "unsupported");
      if (Notification.permission === "denied") return setStatus("denied");
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const keyRes = await getPushPublicKey();
        if (keyRes.ok) keyRef.current = keyRes.key;
        const sub = await reg.pushManager.getSubscription();
        if (cancelled) return;
        if (sub && Notification.permission === "granted") {
          // A subscription made with an old key can't receive our pushes; drop it.
          const subKey = bytesToBase64Url(sub.options?.applicationServerKey);
          if (keyRef.current && subKey && subKey !== keyRef.current) {
            await sub.unsubscribe().catch(() => {});
            return setStatus("off");
          }
          // Re-save quietly so the server has it for whoever is logged in now.
          savePushSubscription(toPlainSub(sub)).catch(() => {});
          return setStatus("on");
        }
        setStatus("off");
      } catch {
        if (!cancelled) setStatus("off");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function turnOn() {
    setNote(null);
    setBusy(true);
    try {
      // Ask first, straight from the tap: iPhone only shows the prompt for a user gesture.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      let key = keyRef.current;
      if (!key) {
        const res = await getPushPublicKey();
        if (!res.ok) throw new Error(res.error);
        key = keyRef.current = res.key;
      }
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: base64UrlToBytes(key),
        }));
      const saved = await savePushSubscription(toPlainSub(sub));
      if (!saved.ok) throw new Error(saved.error);
      setStatus("on");
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setNote(null);
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => {});
      }
      setStatus("off");
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setNote(null);
    setBusy(true);
    try {
      const res = await sendTestPush();
      setNote(res.ok ? t.testSent : res.error);
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") return null;
  if (status === "on" && hidden === "on") return null;
  if (status !== "on" && hidden && hidden !== "on" && Date.now() < Number(hidden)) return null;

  function hide(forGood: boolean) {
    const v = forGood ? "on" : String(Date.now() + NOT_NOW_MS);
    writeHidden(v);
    setHidden(v);
  }

  const dismissBtn =
    "font-sans text-xs text-white/50 hover:text-white/80 underline underline-offset-2 transition";

  const btn =
    "shrink-0 inline-flex items-center px-4 py-2 text-[10px] tracking-[0.25em] font-semibold bg-gradient-to-b from-gold-100 to-gold-600 text-black rounded-sm hover:brightness-110 transition disabled:opacity-60";

  if (status === "on") {
    return (
      <div className="border-b border-green-400/30 bg-green-400/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-sans text-sm text-green-200">{t.on}</p>
            {note && <p className="font-sans text-xs text-white/70 mt-0.5">{note}</p>}
          </div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={test} disabled={busy} className={btn}>
              {t.sendTest}
            </button>
            <button
              type="button"
              onClick={turnOff}
              disabled={busy}
              className="font-sans text-xs text-white/50 hover:text-white/80 underline underline-offset-2 transition disabled:opacity-60"
            >
              {t.turnOff}
            </button>
            <button type="button" onClick={() => hide(true)} className={dismissBtn}>
              {t.hide} ✕
            </button>
          </div>
        </div>
      </div>
    );
  }

  let heading = t.heading;
  let body: string = t.body;
  let showButton = false;
  if (status === "ios-install") {
    heading = t.iosHeading;
    body = t.iosSteps;
  } else if (status === "ios-old") {
    heading = t.iosHeading;
    body = t.iosOld;
  } else if (status === "denied") {
    body = t.denied;
  } else if (status === "unsupported") {
    body = t.unsupported;
  } else {
    showButton = true;
  }

  return (
    <div className="border-b border-gold-400/40 bg-gold-400/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-base text-gold-100">{heading}</p>
          <p className="font-sans text-xs text-white/70 break-words">{body}</p>
          {note && <p className="font-sans text-xs text-red-300 mt-1">{note}</p>}
        </div>
        <div className="flex items-center gap-4 shrink-0">
          {showButton && (
            <button type="button" onClick={turnOn} disabled={busy} className={btn}>
              {busy ? t.working : t.turnOn}
            </button>
          )}
          <button type="button" onClick={() => hide(false)} className={dismissBtn}>
            {t.notNow}
          </button>
        </div>
      </div>
    </div>
  );
}
