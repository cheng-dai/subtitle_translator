# Ideas parking lot

Ideas we want to keep but are not working on yet. Add new ones at the bottom of
the right section with the date, and note who suggested ideas that did not come
from the product owner. When an idea is picked up, move it out of here
into a design doc.

## Product direction

### Extract language chunks and help users learn them (2026-12-14)

Lingon should become useful for pulling language chunks (multi-word phrases,
collocations and fixed expressions, not only single words) out of what the user
watches, and for helping them learn those chunks.

Open questions:

- How chunks are found: picked by the user (selection already exists), suggested
  automatically, or both.
- Where they are kept and reviewed: inside Lingon, exported (e.g. Anki), or both.
- How the original context (sentence, video, timestamp) travels with each chunk
  so it can be replayed.

### Highlight to explain on any website (2026-12-19)

Select text on any website and have Lingon translate or explain it, not only
subtitles on the supported video sites.

How it gets access decides the cost *(split suggested by Claude)*:

- **Right-click "Explain with Lingon" or a keyboard shortcut first.** Uses
  `activeTab`, which Lingon already has: no new permission, no Chrome prompt,
  works everywhere from day one. Nothing appears on its own.
- **An automatic button on every selection later, as an opt-in.** Needs access
  to all websites. Make it an optional permission behind a Settings switch, so
  only people who turn it on are asked and nobody is switched off. Don't make
  "all websites" required: Chrome's warning becomes "Read and change all your
  data on all websites", store review gets stricter, and it contradicts
  Lingon's privacy pitch (discussed 2026-12-19).

## Subtitle controls

- **All controls outside the box (for 2.1, 2026-12-15).** Move ‹ ↺ › and
  0.75× out of the box into one toolbar above it: navigation and replay on the
  left, 文A and − on the right, shown while the subtitles are pointed at, like
  the 文A/− group today. The box then holds only the subtitles. Today the
  always-visible button row makes the box about 40 px taller and covers more of
  the video. Things to get right:
  - The box grows upward with two-line subtitles, so a toolbar above it would
    jump as lines change. Give the box a fixed two-line height or pin the
    toolbar's position.
  - Replay is no longer one click away while the mouse is still. Keyboard
    shortcuts (below) would cover that.
  - Below the box doesn't work: it usually sits just above the player's own
    controls.
  - Check narrow players and the side-by-side layout, and where the replay
    status text goes.

  Held back from 2.0 because it is nearly ready and this needs testing on all
  three sites. *(Suggested by Claude.)*

- **Peek at a hidden translation (2026-12-14).** When the translation is hidden,
  blur it instead and reveal it while hovering or tapping, so checking one line
  takes no extra click. *(Suggested by Claude.)*

## Deferred from YouTube support (2026-12-14)

All suggested by Claude while adding YouTube support.

- **Separate on/off for YouTube.** The subtitle toggle covers every site, so
  people who installed Lingon for SVT get it on every YouTube video too. A
  YouTube-specific setting, off by default, would avoid that.
- **YouTube Shorts and embedded YouTube players** on other sites are not
  supported.
- **Better auto-generated captions.** They arrive as short fragments without
  punctuation; merging them into sentences would help both reading and
  translation.
- **Keyboard shortcuts** for the subtitle controls. YouTube already uses many
  single-key shortcuts, so these need care.

## Setup

- **Hide SVT Play and UR Play's own subtitles automatically** while Lingon
  shows subtitles, as Lingon already does on YouTube. People then never need
  to find the player's "Av" setting, and the first "Good to know" tip can go.
  *(Suggested by Claude.)*
- **Ask for feedback on uninstall** with `chrome.runtime.setUninstallURL`,
  pointing at a short form: the one moment people who leave can say why.
  *(Suggested by Claude.)*
