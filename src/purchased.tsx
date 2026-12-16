import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Check, Copy } from "lucide-react";
import "./purchased.css";

// Opened by the background worker in place of Stripe's plain-text page, once
// the license has activated itself. Shows the key for reinstalls, with a copy
// button the plain-text page can't have.

// One short fall of paper in lingonberry colours: berry reds, leaf greens and a
// touch of gold. The only colour in Lingon's pages, saved for this moment.
// Skipped when the person prefers less motion.
function Confetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const ratio = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.scale(ratio, ratio);

    const colors = ["#c8102e", "#9f1239", "#e11d48", "#fb7185", "#3f7d3a", "#6aa84f", "#d99a1e"];
    const pieces = Array.from({ length: 70 }, () => ({
      x: width * (0.2 + Math.random() * 0.6),
      y: -20 - Math.random() * height * 0.3,
      w: 4 + Math.random() * 5,
      h: 2 + Math.random() * 4,
      vx: (Math.random() - 0.5) * 1.6,
      vy: 1.6 + Math.random() * 2.2,
      angle: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 0.18,
      sway: Math.random() * Math.PI * 2,
      color: colors[Math.floor(Math.random() * colors.length)] ?? "#171717",
    }));

    const duration = 2800;
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const elapsed = now - start;
      // Fade out over the last 0.8 s so it ends softly instead of stopping.
      const alpha = Math.min(1, Math.max(0, (duration - elapsed) / 800));
      context.clearRect(0, 0, width, height);
      context.globalAlpha = alpha;
      for (const piece of pieces) {
        piece.sway += 0.05;
        piece.x += piece.vx + Math.sin(piece.sway) * 0.6;
        piece.y += piece.vy;
        piece.angle += piece.spin;
        context.save();
        context.translate(piece.x, piece.y);
        context.rotate(piece.angle);
        context.fillStyle = piece.color;
        context.fillRect(-piece.w / 2, -piece.h / 2, piece.w, piece.h);
        context.restore();
      }
      if (elapsed < duration) frame = requestAnimationFrame(draw);
      else context.clearRect(0, 0, width, height);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 h-full w-full" />;
}

function Purchased() {
  const [licenseKey, setLicenseKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void chrome.storage.local.get("licenseKey").then((stored) => {
      if (typeof stored.licenseKey === "string") setLicenseKey(stored.licenseKey);
    });
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyKey = async () => {
    if (!licenseKey) return;
    try {
      await navigator.clipboard.writeText(licenseKey);
      setCopied(true);
    } catch {
      // Clipboard refused: select the key so Cmd/Ctrl+C still works.
      const code = document.querySelector("code");
      if (code) window.getSelection()?.selectAllChildren(code);
    }
  };

  return (
    <>
      <Confetti />
      <main className="mx-auto max-w-xl px-5 pb-16 pt-10 text-neutral-900 sm:px-8">
        <section className="mt-6 sm:mt-12">
          <h1 className="text-4xl font-medium leading-tight tracking-tight">Lingon is unlocked</h1>
          <p className="mt-4 text-base leading-7 text-neutral-600">
            Thank you for buying Lingon. It’s yours for good, with no subscription.
          </p>
        </section>

        {licenseKey && (
          <section aria-labelledby="key-heading" className="mt-10 border-t border-neutral-200 pt-8">
            <h2 id="key-heading" className="text-sm font-medium">Save your license key</h2>
            <div className="mt-3 flex items-stretch border border-neutral-500">
              <code className="min-w-0 flex-1 select-all overflow-x-auto px-3 py-3 font-mono text-sm tracking-wide">
                {licenseKey}
              </code>
              <button
                type="button"
                onClick={() => void copyKey()}
                aria-label={copied ? "License key copied" : "Copy license key"}
                className="flex w-24 shrink-0 items-center justify-center gap-1.5 border-l border-neutral-500 text-sm text-neutral-900 transition-colors hover:bg-neutral-100"
              >
                {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <p role="status" className="sr-only">{copied ? "License key copied" : ""}</p>
            <p className="mt-3 text-sm leading-6 text-neutral-600">
              You need it if you reinstall Lingon or use it in another browser: paste it under
              “Already purchased?” in the Lingon popup. Keep it with your Stripe receipt.
            </p>
          </section>
        )}

        <p className="mt-10 border-t border-neutral-200 pt-8 text-base leading-7 text-neutral-600">
          {licenseKey ? "Once you’ve saved it, you can close this tab" : "You can close this tab"} and go
          back to your video.
        </p>
      </main>
    </>
  );
}

const container = document.getElementById("purchased");
if (container) createRoot(container).render(<Purchased />);
