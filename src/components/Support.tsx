import { useState } from "react";

interface SupportProps {
  onClose: () => void;
}

const SWISH_QR_SRC = "swish-qr.png";

const Support = ({ onClose }: SupportProps) => {
  const [swishQrAvailable, setSwishQrAvailable] = useState(true);

  return (
    <div className="absolute inset-0 z-50 flex flex-col bg-stone-50 text-slate-900">
      <div className="border-b border-stone-200 bg-white px-4 py-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Support developer</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Your support means a lot. Thank you!
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-stone-100 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-300"
          >
            Close
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <section className="space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-xs font-semibold text-slate-900">
              Buy Me a Coffee/Beer
            </h3>
          </div>
          <a
            href="https://buymeacoffee.com/chengdai"
            target="_blank"
            rel="noopener noreferrer"
            className="block rounded-md bg-slate-950 px-3 py-2 text-center text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
          >
            Open Buy Me a Coffee
          </a>
        </section>

        <section className="space-y-2 border-t border-stone-200 pt-4">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="text-xs font-semibold text-slate-900">Swish</h3>
          </div>

          {swishQrAvailable ? (
            <div className="rounded-md border border-stone-200 bg-white p-3">
              <img
                src="swish-qr.jpeg"
                alt="Swish QR code"
                className="mx-auto aspect-square w-40 rounded-md object-contain"
                onError={() => setSwishQrAvailable(false)}
                onLoad={() => setSwishQrAvailable(true)}
              />
            </div>
          ) : (
            <div className="flex h-44 items-center justify-center rounded-md border border-dashed border-stone-300 bg-white px-4 text-center text-xs leading-relaxed text-slate-500">
              Swish QR coming soon
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default Support;
