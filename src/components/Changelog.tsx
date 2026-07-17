import {
  changelog,
  getChangesSinceVersion,
  type ChangelogEntry,
} from "@/data/changelog";

interface ChangelogProps {
  previousVersion?: string;
  onClose: () => void;
}

const changeTypeStyles = {
  feature: "text-emerald-700",
  improvement: "text-sky-700",
  fix: "text-amber-700",
};

const changeTypeLabels = {
  feature: "New",
  improvement: "Improved",
  fix: "Fixed",
};

const Changelog = ({ previousVersion, onClose }: ChangelogProps) => {
  const latestEntry = changelog[0];
  const entries: ChangelogEntry[] = previousVersion
    ? getChangesSinceVersion(previousVersion)
    : latestEntry
      ? [latestEntry]
      : [];

  return (
    <div className="absolute inset-0 bg-stone-50 z-50 flex flex-col text-slate-900">
      {/* Header */}
      <div className="bg-white px-4 py-4 border-b border-stone-200">
        <h2 className="text-sm font-semibold">What's new</h2>
        <p className="mt-1 text-xs text-slate-500">
          Recent improvements and fixes.
        </p>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {entries.length === 0 ? (
          <p className="text-slate-500 text-sm">No new changes to show.</p>
        ) : (
          <div className="flex flex-col gap-4">
            {entries.map((entry) => (
              <div key={entry.version} className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold text-slate-900 text-sm">
                    v{entry.version}
                  </span>
                  <span className="text-slate-400 text-xs">{entry.date}</span>
                </div>
                <ul className="flex flex-col divide-y divide-stone-200 border-y border-stone-200">
                  {entry.changes.map((change, index) => (
                    <li key={index} className="flex items-start gap-3 py-2.5">
                      <span
                        className={`min-w-[54px] text-[10px] font-semibold uppercase tracking-wide ${changeTypeStyles[change.type]}`}
                      >
                        {changeTypeLabels[change.type]}
                      </span>
                      <span className="text-slate-700 text-xs leading-relaxed">
                        {change.description}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-stone-200 bg-white">
        <button
          onClick={onClose}
          className="w-full rounded-md bg-slate-950 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

export default Changelog;
