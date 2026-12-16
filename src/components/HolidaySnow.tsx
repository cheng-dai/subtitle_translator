import { useMemo } from "react";
import { Snowflake } from "lucide-react";
import { isHolidaySeason } from "@/data/season";

const FLAKES = 9;

// Snowflakes drifting down behind the popup header during the holidays (the
// same dates as the tree). Only in the header, so the controls below stay
// calm; pale, so the real icons stay readable. Hidden from screen readers and
// switched off for people who prefer less motion (popup.css).
export default function HolidaySnow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: FLAKES }, (_, index) => ({
        left: `${((index + 0.5) / FLAKES) * 100 + (Math.random() - 0.5) * 8}%`,
        size: 7 + Math.round(Math.random() * 5),
        duration: 4.5 + Math.random() * 3.5,
        // Negative delays start each flake part-way down, so the header opens
        // with snow already falling.
        delay: -Math.random() * 8,
        sway: 3 + Math.random() * 6,
        spin: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 6),
        opacity: 0.6 + Math.random() * 0.4,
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
          <Snowflake
            size={flake.size}
            strokeWidth={2.25}
            className="holiday-snow-flake"
            style={{ opacity: flake.opacity, animationDuration: `${Math.abs(flake.spin)}s`, animationDirection: flake.spin < 0 ? "reverse" : "normal" }}
          />
        </span>
      ))}
    </div>
  );
}
