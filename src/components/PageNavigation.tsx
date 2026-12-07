import { BarChart3, Settings } from "lucide-react";

export default function PageNavigation({ current }: { current: "statistics" | "settings" }) {
  return (
    <nav aria-label="Lingon pages" className="flex shrink-0 gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm">
      {([
        { id: "statistics", label: "Statistics", href: "dashboard.html", Icon: BarChart3 },
        { id: "settings", label: "Settings", href: "settings.html", Icon: Settings },
      ] as const).map(({ id, label, href, Icon }) => (
        <a key={id} href={href} aria-current={current === id ? "page" : undefined}
          className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${current === id ? "bg-orange-50 text-orange-700" : "text-slate-500 hover:bg-stone-50 hover:text-slate-900"}`}>
          <Icon size={16} aria-hidden="true" />{label}
        </a>
      ))}
    </nav>
  );
}
