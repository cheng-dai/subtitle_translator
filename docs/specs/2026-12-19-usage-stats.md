---
status: building
size: big
risk: data, store
budget: 1 day
---
# Daily usage stats

## Problem
The Chrome Web Store shows about 200 daily users, but under 20 people have paid.
The store counts every enabled install, including people whose trial ended on
the 1.8 update (around 2026-12-10) and who can no longer use Lingon. Lingon
sends nothing about usage, so the owner can't tell how many people really use
it, how many locked-out people still try, or where people drop off between the
trial and paying.

## Success and kill lines (write before building)
Metric: installations that send at least one report. Success: reports from
≥ 30 installations within 7 days of release. Kill: < 10 → check that sending
works before reading anything into the numbers.

## Done means
- Given stats are on, when someone opens a video on SVT Play and Lingon shows
  subtitles, then that day's report says SVT was used.
- Given the trial has ended, when someone opens a video, then that day's
  report says they opened a video while locked out.
- Given someone opens the popup, then that day's report says so; clicking
  Buy makes the report say Buy was clicked.
- A day's report is sent once, the first time Lingon is active on a later day
  (or the browser starts), and never again; a failed send is retried next time.
- Given stats are off in Settings, then nothing is recorded or sent.
- A checkout started from Lingon carries the hashed installation ID in its
  Stripe metadata, so a payment can be matched to its installation.
- The report never contains a URL, video ID, programme name, subtitle text or
  watch time.

## Not doing
- Per-event tracking, timestamps finer than a day, or watch time.
- A dashboard. Saved SQL queries in Supabase answer the two questions.
- Third-party analytics (Google Analytics, PostHog).
- The in-player "trial ended" message (separate change, likely worth more).

## Release plan
Platform: Chrome, in 2.1 together with YouTube as a required permission
(`2026-12-19-youtube-required.md`). No new permissions: the Supabase host is already in
`host_permissions`. The migration and the `usage-report` function must be
deployed (by the owner) before the extension ships; until then reports fail
and are retried. Rollback: release without the sender; the table stays.
Store: update the listing's privacy practices and the privacy policy before
publishing.

## Design

### Approaches considered
1. **One daily summary per installation** (chosen): a few yes/no answers and
   the access state, sent once per active day to Lingon's own backend.
2. **An event per action** ("trial started", "video opened on SVT", "Buy
   clicked"): more detail, but more requests, code and disclosure, and its
   "video opened" stream comes close to a viewing history, which the README
   promises stays on the device.
3. **A product analytics service (PostHog)**: free dashboards, but usage goes
   to another company, its key ships in the extension, and the privacy policy
   must name it.

Chosen by Claude when the owner asked for a recommendation: it answers both
questions (how many really use Lingon; trial → paid) with the least data
leaving the browser.

### What a report holds
Sent to a new edge function `usage-report` (no JWT, like the licensing
functions) as JSON:

| Field | Value |
|---|---|
| `installationId` | the existing `licenseInstallationId`; the server stores only its SHA-256, like `explain-subtitle` |
| `day` | the UTC date the report covers, `YYYY-MM-DD` |
| `version` | the manifest version |
| `access` | `not_started`, `trial`, `ended` or `paid`, at the last activity that day |
| `sites` | the subset of `svt`, `urplay`, `youtube` where Lingon showed subtitles |
| `lockedVideo` | opened a video while access had ended |
| `popupOpened` | opened the popup (with `access`, this also says whether they saw the trial-ended card, since every unpaid popup shows Buy) |
| `clickedBuy` | started a checkout |

### In the extension (`src/background.js`)
- The day's answers live in `chrome.storage.local` under `usageDay`.
  Recording is a no-op when `usageStatsEnabled` is `false`.
- Hooks (checked against the code by the builder check):
  - **Site used:** where `handleLoadSubtitle` returns `loaded: true`, the
    point subtitles really start (and where the trial starts). `videoFound`
    only lists tracks.
  - **Locked video:** at the "License required" refusal in
    `handleRuntimeMessage`, which runs before any action handler. Because the
    popup turns `subtitlesEnabled` off once access has ended, content.js
    stops asking at all; see "Open for the owner".
  - **Popup opened:** only on the popup's own `getLicenseStatus` request
    (checked with `sender.url`), not the internal calls on every message.
  - **Buy clicked:** `createCheckout`.
- Before recording on a new UTC day, the stored day moves to
  `usagePending` and is sent; it is cleared only after a 2xx. Also tried on
  `runtime.onStartup`. At most one pending report is kept; an older unsent
  one is replaced.
- `createCheckout` sends `installationId`; `create-checkout` adds its SHA-256
  to the session's and payment intent's metadata as `installation_hash`. The
  field is optional, because older versions send no body. The webhook does not
  copy it into `licenses` (Claude's call: Stripe already holds it).
- Turning stats off also deletes `usageDay` and `usagePending`.

### On the server
- Migration: table `usage_days (installation_hash text, day date, version
  text, access text, sites text[], locked_video bool, popup_opened bool,
  saw_buy bool, clicked_buy bool, received_at timestamptz)`, primary key
  `(installation_hash, day)`, RLS on with no policies (service role only).
- `usage-report` (`verify_jwt = false` in `config.toml`, like the licensing
  functions) validates every field (known values only, installation ID
  format, small body, day not in the future and at most 30 days old), and
  upserts. A repeat for the same day overwrites it. Anyone can post to it, so
  made-up IDs could inflate counts; accepted for now.
- Two saved queries as views, created `with (security_invoker = true)` and
  with `revoke all ... from anon, authenticated`, like the `ai_trials`
  migration, because views in `public` are otherwise readable through the
  Data API: daily active installations by site, and per installation the
  first day seen in each access state, for the trial → ended → paid path.

### Settings and docs
- Settings: "Share usage stats" (not called anonymous: a purchase is linked to its usage through Stripe) switch under the activity tracking
  one, with one line saying what is sent.
- README privacy text, a `docs/decisions.md` entry, and the store's privacy
  practices and privacy policy.

### Decided by the owner (2026-12-19)
- **Locked-out pages report that a video was opened.** While access has
  ended, content.js sends one "video opened" message per video page even
  though subtitles are off, and the background records `lockedVideo` (and
  the site) for that day. The same message can later drive the in-player
  "trial ended" note.
- **On by default.** Stats are sent unless turned off in Settings
  ("Share usage stats" (not called anonymous: a purchase is linked to its usage through Stripe)). The owner accepts the consent risk; the
  privacy text says what is sent and how to turn it off.

### Left to the builder
Naming inside the code, the exact Settings wording, and the SQL of the two
views.

## Outcome (fill at day 14)
Shipped <date, version>. Result: <numbers vs lines>.
Read the numbers knowing that a day is reported only on a later active day or
browser start: someone who uses Lingon once and uninstalls is never counted.
Decision: keep | iterate | remove → docs/decisions.md entry.
