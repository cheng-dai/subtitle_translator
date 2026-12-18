# Ask for YouTube access on YouTube itself: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Until YouTube access is granted, every tab that loads youtube.com shows Chrome's site access request for Lingon.

**Architecture:** The background worker calls `chrome.permissions.addHostAccessRequest({ tabId, pattern })` for each tab that finishes loading, and once for every open tab on install, update and browser start. Chrome only shows the request on URLs matching the pattern, so no tab URLs are needed. Accepting fires the existing `permissions.onAdded` path, which registers the YouTube scripts and reloads the tab.

**Tech Stack:** Plain JS service worker (`src/background.js`), `bun:test` with a `node:vm` fixture.

**Spec:** `docs/specs/2026-12-18-youtube-access-request.md`

## Global Constraints

- No change to `src/manifest.json`. The existing test in `src/youtube-access.test.js` that pins `permissions` and `optional_host_permissions` must keep passing.
- Request pattern: exactly `"https://www.youtube.com/*"` (the existing `YOUTUBE_ORIGINS[0]`).
- Local flag name: `youtubeAccessDeclined` in `chrome.storage.local`.
- Errors from `addHostAccessRequest` are swallowed (Chrome 159 throws for rate limiting and for "already has access").
- Do not commit, bump the version or package (AGENTS.md).

## Review Focus

- A burst of `status: "complete"` events on one YouTube tab: the rejected calls must not surface as unhandled rejections or console errors. Test: `addHostAccessRequest` that rejects does not make the listener throw.
- The user turns YouTube off in Settings, then browses YouTube: no request comes back. Test: after `onRemoved` with the YouTube origin, an update adds nothing.
- The user turns YouTube back on, then off again via Chrome: the flag follows the latest change. Test: `onAdded` clears the flag.
- `onRemoved` for a non-YouTube origin must not set the flag. Test: removing `https://example.com/*` leaves requests on.
- Access already granted: no request is added (Chrome would throw anyway, but don't rely on it). Test: granted → zero calls.

---

### Task 1: Site access request in the background worker

**Files:**
- Modify: `src/background.js` (near `syncYouTubeAccess`/`handleYouTubeAccessGranted` ~line 245-269; listeners ~line 1434-1477)
- Test: `src/youtube-access.test.js` (extend its `fixture`; this replaces the spec's "new test file", since this file already stubs the permissions API)
- Modify: `docs/decisions.md` (new entry at the top), `README.md` (`## YouTube` paragraph, line ~20-22)

**Interfaces:**
- Produces: `async function askForYouTubeAccess(tabId: number): Promise<void>` and `async function askForYouTubeAccessInOpenTabs(): Promise<void>` in `background.js`.

- [ ] **Step 1: Extend the fixture.** In `src/youtube-access.test.js` `fixture()`, add options `declined = false` and `openTabs = []`. Stub `chrome.permissions.addHostAccessRequest` to push its argument to `calls.requested` (option `requestFails` makes it reject with `new Error("rate limiting")`). Stub `chrome.storage.local.get/set` over an object seeded with `{ youtubeAccessDeclined: declined }`, promise style. Make `tabs.query({})` return `openTabs` when called with an empty filter (keep the current active-tab behaviour otherwise). Capture the `tabs.onUpdated`, `runtime.onInstalled` and `runtime.onStartup` listeners. Return `calls`, `storage`, and those listeners.

- [ ] **Step 2: Write the failing tests** in a new `describe("Chrome's site access request")`:
  - `"a tab that finishes loading gets a YouTube access request"`: not granted; `onUpdated(7, { status: "complete" }, {})`; settle; `calls.requested` equals `[{ tabId: 7, pattern: "https://www.youtube.com/*" }]`.
  - `"other tab updates do not add a request"`: `onUpdated(7, { title: "x" }, {})` → `[]`.
  - `"open tabs get the request on install, update and browser start"`: `openTabs: [{ id: 1 }, { id: 2 }]`; call `onInstalled({ reason: "update", previousVersion: "2.0.5" })` → tab IDs 1 and 2 requested; same for `onStartup()` in a fresh fixture.
  - `"no request once YouTube access is granted"`: `granted: true` → `[]`.
  - `"no request after the user turned YouTube off"`: call `onRemoved({ origins: ["https://www.youtube.com/*"] })`; `storage.youtubeAccessDeclined` is `true`; next update → `[]`.
  - `"turning YouTube on again clears the flag"`: `declined: true`; `onAdded({ origins: ["https://www.youtube.com/*"] })` → `storage.youtubeAccessDeclined` is `false`.
  - `"removing another site does not stop the request"`: `onRemoved({ origins: ["https://example.com/*"] })`; update → one request.
  - `"a refused request is ignored"`: `requestFails: true`; update does not throw, and `calls.requested` still has one entry.

- [ ] **Step 3: Run them and see them fail.** Run: `bun test src/youtube-access.test.js`. Expected: the new tests fail (`addHostAccessRequest` never called / flag undefined); existing tests pass.

- [ ] **Step 4: Implement in `src/background.js`.**
  - `askForYouTubeAccess(tabId)`: return if `chrome.permissions.contains({ origins: YOUTUBE_ORIGINS })` or `(await chrome.storage.local.get("youtubeAccessDeclined")).youtubeAccessDeclined`; otherwise `await chrome.permissions.addHostAccessRequest({ tabId, pattern: YOUTUBE_ORIGINS[0] })` inside try/catch, logging with `debugLog` only. Comment why: Chrome shows it only on matching URLs, so tab URLs (which need a history permission) aren't needed.
  - `askForYouTubeAccessInOpenTabs()`: `chrome.tabs.query({})`, then `askForYouTubeAccess(tab.id)` for each.
  - Existing `tabs.onUpdated` listener: on `changeInfo.status === "complete"`, also `void askForYouTubeAccess(tabId)`.
  - `runtime.onInstalled`: `void askForYouTubeAccessInOpenTabs()` for every reason (before the early `return` in the install branch). Add `chrome.runtime.onStartup.addListener(() => void askForYouTubeAccessInOpenTabs())`.
  - `permissions.onRemoved`: when `permissions?.origins?.some(isYouTubeUrl)`, `chrome.storage.local.set({ youtubeAccessDeclined: true })`; keep the existing `syncYouTubeAccess()`. In `handleYouTubeAccessGranted`, after the origin check, set `youtubeAccessDeclined: false`.
  - The other background fixtures (`youtube-subtitles.test.js`, etc.) stub no `onStartup`. Either guard with `chrome.runtime.onStartup?.addListener` or add the stub to each fixture. Pick the guard if it keeps fixtures untouched.

- [ ] **Step 5: Run the tests and see them pass.** Run: `bun test`. Expected: all pass. Run: `bun run check`. Expected: no errors.

- [ ] **Step 6: Docs.**
  - `docs/decisions.md`: new top entry "2026-12-18: Chrome asks for YouTube access on YouTube pages". What: the request, when it's added, the `youtubeAccessDeclined` flag. Why: people opening YouTube never found the popup card. Options 2 (SVT/UR note) and 3 (welcome page) were considered. Decided by: the product owner (option 1); details proposed by Claude.
  - `README.md` `## YouTube`: say that until YouTube is on, Chrome shows Lingon's access request on YouTube pages (in the toolbar, or under the puzzle-piece button) and Allow turns it on. The popup button and Settings still work.

- [ ] **Step 7: Build.** Run: `bun run build`. Expected: `✓ built`. Then `grep -c askForYouTubeAccess dist/background.js` ≥ 1.

### Task 2: Manual check in Chrome (product owner)

- [ ] Load `dist/` in a Chrome profile where YouTube isn't enabled, and open a YouTube video. Lingon's request appears in the toolbar or under the puzzle-piece button.
- [ ] Click Allow. The tab reloads and subtitles appear.
- [ ] Settings → YouTube → off, then open YouTube: no request.
