---
status: shaped
size: small
risk: none         # no manifest or permission change; uses the existing optional YouTube permission
budget: 1 day
---
# Ask for YouTube access on YouTube itself

## Problem
YouTube is opt-in (docs/decisions.md, 2026-12-15). The only ways to turn it on
are the popup's "Enable on YouTube" card and Settings → YouTube. Someone who
opens YouTube sees nothing happen and may never open the popup, so they never
find out Lingon works there. Lingon can't show anything on YouTube before
access is granted, and can't see which tabs are on YouTube without a
browsing-history permission (which would switch Lingon off for every existing
user).

## Success and kill lines (write before building)
Metric: none available. Lingon has no telemetry. Judged by support mail and
store reviews about YouTube "not working". Kill: people report it as nagging →
remove the request and keep the popup card only.

## Done means
- Given YouTube access is not granted, when a tab finishes loading a
  youtube.com page, Chrome shows Lingon's site access request on that tab.
- Given an open YouTube tab when Lingon is installed or updated, that tab gets
  the request without a reload.
- Given the user accepts it, Lingon's YouTube scripts are registered and the
  tab reloads with subtitles (existing `permissions.onAdded` path).
- Given access is granted, or the user turned YouTube off (Settings or
  Chrome's site access), no request is added.
- Errors from Chrome (rate limiting, "already has access") are ignored.

## Not doing
- No note on SVT/UR, no welcome page (options 2 and 3, not chosen).
- No change to the popup card or Settings.
- No new manifest permissions.

## Release plan
Platform(s): Chrome 138+ (the API needs 133) · staged rollout: no ·
rollback: release without the request · data/permission changes: one local
flag, `youtubeAccessDeclined`.

## Design

**Approaches considered.** (1) Chrome's site access request
(`chrome.permissions.addHostAccessRequest`): shown by Chrome on YouTube itself,
one-click Allow, no new permission, but subtle when Lingon isn't pinned (it
sits behind the puzzle-piece button). (2) A one-time note in the SVT/UR
overlay: only reaches SVT/UR users. (3) A page opened after install: changes
the "no welcome message" decision (2026-12-17). The product owner chose (1).

**What a spike in Chrome 159 showed.** `addHostAccessRequest({ tabId, pattern:
"https://www.youtube.com/*" })` succeeds on any tab and only shows on YouTube
URLs, so the background doesn't need to know a tab's URL. Calls in quick
succession on the same tab are rate-limited (the first one still stands). On
a host Lingon already has access to, it throws "already has access". Clicking
Allow could not be scripted and needs a manual check.

**How.**
- `background.js`: `askForYouTubeAccess(tabId)`. If YouTube access is not
  granted and `youtubeAccessDeclined` is not set, add the request with the
  YouTube pattern; swallow errors. Called from the existing `tabs.onUpdated`
  listener on `status === "complete"`, and for every open tab
  (`chrome.tabs.query({})`, IDs only) when the worker starts after install or
  update.
- `permissions.onRemoved` with a YouTube origin sets `youtubeAccessDeclined`;
  `permissions.onAdded` with one clears it.
- Tests in a new `src/youtube-access-request.test.js` with the `node:vm`
  background fixture.
- `docs/decisions.md` entry; README line on how YouTube gets turned on.

**Left to the builder.** Exact placement of the worker-start pass (on
`onInstalled` vs. on every worker start; the request survives in Chrome, so
`onInstalled` plus `onStartup` is enough).
