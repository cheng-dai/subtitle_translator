export interface ChangelogChange {
  type: "feature" | "improvement" | "fix";
  // Optional headline and emoji, shown big on the What's new page.
  title?: string;
  emoji?: string;
  description: string;
}

export interface ChangelogEntry {
  version: string;
  date: string;
  // A name for the release ("Christmas update"), one friendly sentence, and
  // an optional sign-off shown at the end of the What's new page.
  title?: string;
  intro?: string;
  outro?: string;
  changes: ChangelogChange[];
}

// Newest first. The first entry must be the manifest's version, and an entry
// has at most four changes, the ones users will notice; tests check both.
export const changelog: ChangelogEntry[] = [
  {
    version: "2.1",
    date: "2026-12-19",
    title: "YouTube, ready to go ▶️",
    intro: "Lingon now works on YouTube from the start, and the subtitle controls got a play button.",
    changes: [
      {
        type: "feature",
        emoji: "🎬",
        title: "YouTube without the extra step",
        description: "Open any YouTube video with subtitles and Lingon is there. No need to enable it in the popup first. To hide it on YouTube, press − on the subtitles; Lingon remembers that for YouTube only.",
      },
      {
        type: "feature",
        emoji: "⏯️",
        title: "Pause right from the subtitles",
        description: "A play/pause button now sits between ‹ and ›, so you can stop to read a line without reaching for the player.",
      },
      {
        type: "fix",
        emoji: "🛠️",
        title: "UR Play starts reliably",
        description: "Subtitles now appear on UR Play even when you press play a while after the page opens.",
      },
      {
        type: "improvement",
        emoji: "📊",
        title: "Usage stats",
        description: "Once a day, Lingon sends a short note with a random ID for this browser: its version, whether your trial is on, and which sites you used it on. Never what you watch. You can turn it off in Settings.",
      },
    ],
  },
  {
    version: "2.0",
    date: "2026-12-14",
    title: "Christmas update 🎄",
    intro: "A small present before the holidays: Lingon comes to YouTube, and it's easier to tell me what you think.",
    outro: "Happy holidays, and thanks for learning with Lingon. 🎄",
    changes: [
      {
        type: "feature",
        emoji: "🎉",
        title: "Lingon on YouTube",
        description: "Now you can use Lingon on YouTube videos too, with subtitles in any language, not just Swedish. Open a video, click Lingon and choose Enable on YouTube.",
      },
      {
        type: "feature",
        emoji: "💬",
        title: "Tell us what you think",
        description: "Found a bug or have an idea? Go to Settings → Feedback and send us a message.",
      },
      {
        type: "improvement",
        emoji: "✨",
        title: "A cleaner layout",
        description: "We reworked the subtitle layout and controls: they stay in place as lines change, the replay buttons sit together, you can resize from any corner, and you can hide the translation when you want to test yourself.",
      },
    ],
  },
  {
    version: "1.8",
    date: "2026-12-07",
    changes: [
      {
        type: "feature",
        description: "Subtitles now show the original line with the translation underneath",
      },
      {
        type: "feature",
        description: "Replay the current line, replay it at 0.75× speed, or jump to the previous or next line",
      },
      {
        type: "feature",
        description: "Statistics page with your watch time and replays, and a Settings page",
      },
      {
        type: "feature",
        description: "Free trial and lifetime license",
      },
    ],
  },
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

// "What's new" (the popup panel and the page) shows only the current version,
// whichever version someone updated from. Older entries are kept as a record.
export const getCurrentRelease = (): ChangelogEntry[] => changelog.slice(0, 1);

// "2026-12-14" → "December 2026"
export const formatReleaseMonth = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" });
