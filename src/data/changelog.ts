export interface ChangelogChange {
  type: "feature" | "improvement" | "fix";
  description: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  changes: ChangelogChange[];
}

export const changelog: ChangelogEntry[] = [
  {
    version: "1.6",
    date: "2026-07-17",
    changes: [
      {
        type: "feature",
        description: "Added translated subtitle support for UR Play programs and series",
      },
      {
        type: "feature",
        description: "Subtitle text can now be resized by dragging the corner of the overlay",
      },
      {
        type: "fix",
        description: "Translated subtitles now follow the active player after fullscreen changes",
      },
      {
        type: "improvement",
        description: "Renamed the extension to Lingon",
      },
    ],
  },
  {
    version: "1.5",
    date: "2026-07-03",
    changes: [
      {
        type: "fix",
        description: "Improved subtitle reliability after Chrome restarts background workers",
      },
      {
        type: "fix",
        description: "Fixed stale translations when switching subtitle tracks or languages",
      },
      {
        type: "improvement",
        description: "The popup now stays open after changing settings",
      },
      {
        type: "improvement",
        description: "Removed the unfinished AI Learning entry for now",
      },
    ],
  },
  {
    version: "1.4",
    date: "2025-01-21",
    changes: [
      {
        type: "improvement",
        description: "Redesigned popup with improved layout and visual hierarchy",
      },
      {
        type: "feature",
        description: "Added changelog to show what's new after updates",
      },
      {
        type: "improvement",
        description: "Better organized controls into logical sections",
      },
    ],
  },
  {
    version: "1.3",
    date: "2025-01-15",
    changes: [
      {
        type: "fix",
        description: "Fixed various bugs and improved stability",
      },
    ],
  },
  {
    version: "1.2",
    date: "2025-01-10",
    changes: [
      {
        type: "improvement",
        description: "Refactored file structure for better maintainability",
      },
    ],
  },
  {
    version: "1.1",
    date: "2025-01-05",
    changes: [
      {
        type: "improvement",
        description: "Enhanced subtitle system and navigation handling",
      },
      {
        type: "fix",
        description: "Fixed subtitle container disappear issue",
      },
    ],
  },
];

export const getLatestVersion = (): string => {
  return changelog[0]?.version ?? "1.0";
};

export const getChangesSinceVersion = (
  previousVersion: string
): ChangelogEntry[] => {
  const index = changelog.findIndex(
    (entry) => entry.version === previousVersion
  );
  if (index === -1) return changelog;
  return changelog.slice(0, index);
};
