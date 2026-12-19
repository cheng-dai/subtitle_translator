---
status: building
size: small
risk: permissions, store
budget: 1 day
---
# YouTube without asking: a required host permission

## Problem
YouTube is an optional permission, so people must find "Enable on YouTube" in
the popup. Chrome's site access request (2.0.6) doesn't help yet: it only
shows in Chrome's new extensions menu, which is still behind the
`extensions-menu-access-control` flag in Chrome 159 (checked 2026-12-19), so
for most people nothing appears.

The 2026-12-15 decision kept YouTube optional because a bigger install warning
makes Chrome turn Lingon off for every existing user until they accept it. The
owner now accepts that cost: the store's ~200 daily users are mostly installs
whose trial ended, and the people actually using Lingon are roughly 20–40.

## Done means
- A new install, or an existing one after accepting the new warning, shows
  subtitles on YouTube with no Enable step.
- The YouTube scripts run once per page, also for people who had enabled
  YouTube before (their runtime-registered scripts are removed on update).
- The popup no longer shows the "Use Lingon on YouTube" card; Settings no
  longer has the YouTube on/off row.
- A test pins the manifest: YouTube in `host_permissions` and in a static
  content script match, the bridge in the page's main world.

## Not doing
- A separate on/off switch for YouTube (parked in `docs/ideas.md`). The
  overlay's − button already hides Lingon per site, and Chrome's own site
  access settings can turn it off for youtube.com.

## Release plan
Chrome, as **2.1** (a release, not a patch): the permission warning grows, so
the release checklist asks for a changelog entry that says why, and the update
note greets people when they turn Lingon back on. Existing users: Chrome turns
Lingon off until they accept "read and change your data on youtube.com".
Rollback: a release that moves YouTube back to optional (it would not need a
new acceptance).

## Design

### Approaches considered
1. **Static content scripts in the manifest** (chosen): YouTube is loaded
   like SVT Play and UR Play. All the runtime machinery goes:
   `syncYouTubeAccess`, the access request (`askForYouTubeAccess…`,
   `youtubeAccessDeclined`), the `permissions.onAdded/onRemoved` handlers for
   YouTube, `src/data/youtube-access.ts`, the popup card and the Settings row.
2. **Keep the runtime registration**, only moving the origin to
   `host_permissions`. Smaller diff, but it keeps code whose only purpose was
   the optional permission, and Settings' "Turn off" would fail, because
   Chrome refuses to remove a required permission.

### Details
- `manifest.json`: add `https://www.youtube.com/*` to `host_permissions`,
  drop `optional_host_permissions`; add two content script entries:
  `youtube-bridge.js` at `document_start` with `"world": "MAIN"`, and
  `watch-tracker.js` + `content.js` + `content.css` at `document_end`.
- `onInstalled`: unregister the old `youtube-bridge` and `youtube-overlay`
  dynamic scripts if present, so nobody runs them twice.
- `scripting` is then only used for that cleanup. Keep it for this release
  (removing a permission is free, but the cleanup needs it); remove it in a
  later release.
- Open YouTube tabs pick Lingon up on their next reload, like SVT and UR.

### Watch out
- Everyone now gets Lingon on every YouTube video while subtitles are on.
  Lingon hides YouTube's own captions while its overlay runs, and per the
  2026-12-14 decision hiding Lingon's overlay does not bring them back.
  Someone who installed Lingon for SVT and hides it on YouTube loses
  YouTube's captions there. Worth revisiting (restore YouTube's captions
  while Lingon is hidden on YouTube) if people report it.

### Docs
README `## YouTube`, a `docs/decisions.md` entry reversing 2026-12-15 (and
retiring the 2026-12-18 access request), the 2.1 changelog entry, and the
store listing's description of what Lingon can access.
