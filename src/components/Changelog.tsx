import { formatReleaseMonth, getCurrentRelease, type ChangelogEntry } from "@/data/changelog";

interface ChangelogProps {
  onClose: () => void;
}

const changeTypeLabels = {
  feature: "New",
  improvement: "Improved",
  fix: "Fixed",
};

// The compact version, for the popup's "What's new" panel. The What's new page
// lays out the same entry bigger (src/whats-new.tsx).
export const ChangelogEntries = ({ entries }: { entries: ChangelogEntry[] }) => (
  <>
    {entries.length === 0 ? (
      <p className="text-neutral-500 text-sm">No new changes to show.</p>
    ) : (
      <div className="flex flex-col gap-6">
        {entries.map((entry) => (
          <div key={entry.version} className="flex flex-col gap-4">
            <div>
              <p className="text-xs text-neutral-500">
                Version {entry.version} · {formatReleaseMonth(entry.date)}
              </p>
              {entry.title && <h3 className="mt-1 text-xl font-medium tracking-tight">{entry.title}</h3>}
              {entry.intro && <p className="mt-2 text-xs leading-relaxed text-neutral-600">{entry.intro}</p>}
            </div>
            <ol className="flex flex-col gap-4 border-t border-neutral-200 pt-4">
              {entry.changes.map((change, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="w-4 shrink-0 text-xs font-medium leading-5 tabular-nums text-neutral-500">{index + 1}.</span>
                  <span className="flex flex-col gap-0.5">
                    <span className="text-xs font-medium leading-5 text-neutral-900">
                      {change.title ?? changeTypeLabels[change.type]}
                      {change.emoji && <span aria-hidden="true"> {change.emoji}</span>}
                    </span>
                    <span className="text-xs leading-relaxed text-neutral-600">{change.description}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    )}
  </>
);

const Changelog = ({ onClose }: ChangelogProps) => {
  const entries = getCurrentRelease();

  return (
    <div className="absolute inset-0 bg-white z-50 flex flex-col text-neutral-900">
      <div className="flex-1 overflow-y-auto px-4 pb-4 pt-5">
        <ChangelogEntries entries={entries} />
      </div>
      <div className="p-4 border-t border-neutral-200 bg-white">
        <button
          onClick={onClose}
          className="w-full bg-neutral-900 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-neutral-700"
        >
          Got it
        </button>
      </div>
    </div>
  );
};

export default Changelog;
