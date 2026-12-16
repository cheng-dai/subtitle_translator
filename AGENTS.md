# Lingon: agent guide

Lingon is a Chrome extension (Manifest V3) for learning languages from video. It
shows the original subtitle with a translation underneath (or beside it) on SVT
Play, UR Play and YouTube, with replay, subtitle navigation and AI explanations.
Translation runs on-device with Chrome's built-in Translator API.

## Commands

| Task | Command |
|---|---|
| Install | `bun install` |
| Build into `dist/` (load this folder unpacked in Chrome) | `bun run build` |
| Rebuild on change | `bun run dev` |
| Tests | `bun test` |
| Typecheck + lint | `bun run check` |
| Release zip (`release/v<version>.zip`) | `bun run package` |

After a build, reload the extension in `chrome://extensions` and refresh the
video tab. Content scripts do not update in open tabs on their own.

Before calling work done, run `bun test` and `bun run check`, and `bun run build`
when anything the extension ships changed.

## How it fits together

- `src/background.js`: service worker. Per-tab state (`tabState`, mirrored to
  `chrome.storage.session` because the worker can be stopped at any time).
  Fetches subtitle tracks, parses them into cues `{ startTime, endTime, text }`,
  translates and caches cues, checks the trial or license, and calls the
  Supabase backend.
- `src/content.js`: runs on the video page. Finds the player's `<video>`, draws
  the overlay, asks the background for the cue at the current time, and handles
  replay, previous/next and in-app navigation (URL polling every 500 ms).
- `src/subtitle-explanations.js`: the Explain panel attached to the overlay.
- `src/watch-tracker.js` + `src/analytics-store.js`: local-only watch time and
  replay statistics shown on the dashboard.
- `src/youtube-bridge.js`: runs in YouTube's own page context (`"world": "MAIN"`)
  because caption tracks live on the page's player object. It reads the track
  list and keeps copies of the caption responses the player downloads.
- `src/popup.tsx`, `src/settings.tsx`, `src/dashboard.tsx`: React pages built by
  Vite. The extension scripts, HTML, CSS and manifest are copied into `dist/`
  as-is by the copy list in `vite.config.ts`. A new plain-JS file must be added
  there or it will be missing from the build.
- `supabase/functions/`: Deno edge functions for licensing, Stripe checkout and
  AI explanations; `supabase/migrations/` holds the schema.

### Sites ("providers")

A video ID is `<provider>:<id>`: `svt:…`, `urplay:…` or `youtube:…`. Adding a
site touches all of these:

- URL → video ID in `content.js` (`getVideoIdFromUrl`), `watch-tracker.js`
  (`getVideoId`) and `background.js` (`getVideoContextFromUrl`,
  `getVideoContextFromVideoId`)
- `fetchSubtitleOptions` and, if the subtitle format is new, `fetchSubtitle` in
  `background.js`
- `src/manifest.json` (content script `matches`; `host_permissions` only if the
  background fetches from that site)
- provider checks in `analytics-store.js` and the badge in `dashboard.tsx`
- the language-change message in `popup.tsx`

### Languages

The source language comes from the selected subtitle track. SVT and UR only
publish Swedish, so their tracks are `sv`. YouTube tracks carry their own
language code. `normalizeLanguageCode` maps codes to ones the Translator API
accepts, and when source and target are the same language nothing is
translated. Do not hardcode `"sv"` in new code.

## Conventions

- Plain JavaScript in the extension scripts, TypeScript in the React pages and
  edge functions. Match the surrounding style.
- Comments explain why, not what.
- New behaviour gets a test. Tests load `background.js` and `content.js` into a
  `node:vm` context with stubbed `chrome` APIs; see
  `src/bilingual-subtitles.test.js` and `src/youtube-subtitles.test.js`.
- Subtitle text must never be stored or sent anywhere except to the
  explanation backend when the user presses Explain.
- User-facing behaviour is documented in `README.md`. In the extension, only
  tips the screen can't show belong in the short "Good to know" list in
  `src/settings.tsx`; buttons explain themselves with tooltips.

## Project docs

- `docs/decisions.md`: decisions already made and why. Check it before
  changing established behaviour, and add an entry when a new decision is made.
- `docs/ideas.md`: parked ideas. Mark ideas you suggest *(Suggested by Claude.)*
  or with your agent's name.
- `docs/release.md`: release checklist.

## Do not, without the user asking

- Deploy edge functions, push migrations or change Supabase secrets.
- Bump the version, package or upload a release.
- Commit or push. Work happens on `develop`; `main` is the released branch.
