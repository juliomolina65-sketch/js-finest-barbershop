"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };

/** Pulls the card token out of a scanned /card/<token> link. */
export function tokenFromScan(text: string): string | null {
  const m = String(text).match(/\/card\/([A-Za-z0-9_-]{24,64})(?:[/?#]|$)/);
  return m ? m[1] : null;
}

/**
 * Rear-camera QR reader. Uses the built-in BarcodeDetector when the browser has
 * it (Android Chrome), otherwise decodes frames with jsQR (iPhone Safari).
 */
export default function QrScanner({
  onResult,
  onError,
}: {
  onResult: (text: string) => void;
  onError: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [ready, setReady] = useState(false);
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) return;
        const video = videoRef.current!;
        video.srcObject = stream;
        video.setAttribute("playsinline", "true");
        await video.play();
        setReady(true);

        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        let detector: Detector | null = null;
        if (BD) {
          try {
            detector = new BD({ formats: ["qr_code"] });
          } catch {
            detector = null;
          }
        }
        const jsQR = detector ? null : (await import("jsqr")).default;

        let last = 0;
        const tick = async (now: number) => {
          if (stopped || done.current) return;
          if (now - last > 200 && video.readyState >= 2) {
            last = now;
            let text: string | null = null;
            try {
              if (detector) {
                const codes = await detector.detect(video);
                text = codes[0]?.rawValue ?? null;
              } else if (jsQR && ctx) {
                const w = video.videoWidth;
                const h = video.videoHeight;
                const scale = Math.min(1, 640 / Math.max(w, h));
                canvas.width = Math.round(w * scale);
                canvas.height = Math.round(h * scale);
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
                text = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
              }
            } catch {
              /* frame not ready; keep going */
            }
            if (text && !done.current) {
              done.current = true;
              onResult(text);
              return;
            }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        if (!stopped) onError();
      }
    })();

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
    // Start once per mount; parent remounts to scan again.
  }, []);

  return (
    <div className="relative w-full max-w-sm mx-auto aspect-square bg-black rounded-lg overflow-hidden border border-gold-700/50">
      <video ref={videoRef} muted playsInline className="w-full h-full object-cover" />
      <div aria-hidden className="absolute inset-8 border-2 border-gold-200/80 rounded-lg" />
      {!ready && <div className="absolute inset-0 flex items-center justify-center text-white/60 text-sm">…</div>}
    </div>
  );
}
