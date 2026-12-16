import { useMemo } from "react";
import { isHolidaySeason } from "@/data/season";

const FLAKES = 16;

// A light snowfall behind the popup's content during the holidays (the same
// dates as the tree). Pale and sparse so text stays easy to read; hidden from
// screen readers and switched off for people who prefer less motion
// (popup.css).
export default function HolidaySnow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: FLAKES }, (_, index) => ({
        left: `${((index + 0.5) / FLAKES) * 100 + (Math.random() - 0.5) * 5}%`,
        size: 3 + Math.random() * 3,
        duration: 9 + Math.random() * 7,
        // Negative delays start each flake part-way down, so the popup opens
        // with snow already falling instead of an empty first few seconds.
        delay: -Math.random() * 16,
        sway: 6 + Math.random() * 10,
        opacity: 0.55 + Math.random() * 0.45,
      })),
    [],
  );

  if (!isHolidaySeason()) return null;
  return (
    <div aria-hidden="true" className="holiday-snow pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      {flakes.map((flake, index) => (
        <span
          key={index}
          className="holiday-snow-fall"
          style={{
            left: flake.left,
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
            ["--sway" as string]: `${flake.sway}px`,
          }}
        >
          <span
            className="holiday-snow-flake"
            style={{ width: flake.size, height: flake.size, opacity: flake.opacity }}
          />
        </span>
      ))}
    </div>
  );
}
