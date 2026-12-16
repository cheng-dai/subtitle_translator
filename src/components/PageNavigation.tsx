import { BarChart3, Settings } from "lucide-react";

// "whats-new" is reached from the update note, so it highlights no tab.
export default function PageNavigation({ current }: { current: "statistics" | "settings" | "whats-new" }) {
  return (
    <nav aria-label="Lingon pages" className="flex shrink-0 gap-1 rounded-none border border-neutral-200 bg-white p-1">
      {([
        { id: "statistics", label: "Statistics", href: "dashboard.html", Icon: BarChart3 },
        { id: "settings", label: "Settings", href: "settings.html", Icon: Settings },
      ] as const).map(({ id, label, href, Icon }) => (
        <a key={id} href={href} aria-current={current === id ? "page" : undefined}
          className={`inline-flex items-center gap-2 rounded-sm px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${current === id ? "text-neutral-900 underline underline-offset-4" : "text-neutral-500 hover:text-neutral-900"}`}>
          <Icon size={16} aria-hidden="true" />{label}
        </a>
      ))}
    </nav>
  );
}
