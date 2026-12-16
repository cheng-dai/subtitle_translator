import { isHolidaySeason } from "@/data/season";

// A small tree next to the name in the popup during the holidays. Decoration
// only, so screen readers skip it; it disappears on its own after 13 January.
export default function HolidayTree() {
  if (!isHolidaySeason()) return null;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 14"
      className="-my-1 h-6 w-[21px]"
      data-testid="holiday-tree"
    >
      <path d="M6 0.5 L9.5 5.5 H7.8 L11 10 H1 L4.2 5.5 H2.5 Z" fill="#3f7d3a" />
      <rect x="5" y="10" width="2" height="3" fill="#7c4a1e" />
      <circle cx="6" cy="0.9" r="0.9" fill="#d99a1e" />
      <circle cx="4.6" cy="8.2" r="0.7" fill="#c8102e" />
      <circle cx="7.6" cy="6.6" r="0.6" fill="#c8102e" />
    </svg>
  );
}
