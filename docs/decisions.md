# Decisions

Decisions already made about how Lingon works, newest first. Before changing
established behaviour, check here first. If you are reversing a decision, add a
new entry that says so rather than editing the old one.

Each entry gives what was decided, why, and who decided. "Proposed by Claude"
means Claude suggested it and the product owner agreed or did not object.

---

## 2026-12-19: svt.se is a required site (SVT news clips)

Lingon runs on `*.svt.se` so it works on videos inside svt.se articles. The
host permission is required, not optional: Chrome turns Lingon off for
existing users until they accept it, shipped with the license-check fix as
2.1.1 so it is one prompt. `*.svt.se` rather than `www.svt.se`, so a later SVT
subdomain needs no new prompt (it also replaces `video.svt.se`). Not "all
websites", even with highlight-anywhere planned: that would be Chrome's
broadest warning; see the idea in docs/ideas.md. The video's ID comes from the
player's `video.svt.se/video/<id>` request (resource timing), since article
addresses don't name it. On svt.se Lingon hides SVT's own captions while it
shows subtitles; on SVT Play viewers still switch them off themselves.

**Why:** the owner wants SVT news supported, and chose reaching everyone
automatically over an opt-in from the popup, accepting that some users won't
re-enable Lingon after a second prompt in a week.

**Decided by:** the product owner (support svt.se, required permission, not
all websites); Claude (`*.svt.se`, how the video is found, captions hidden on
svt.se only, smaller text in narrow players; spec
`docs/specs/2026-12-19-svt-news.md`).

## 2026-12-19: A failed license check is not a "no"

Lingon removes a buyer's access only when `validate-license` clearly says no
(400 for a malformed key, 403 for a refunded or over-used license). A server
error, rate limiting, an unreadable answer or no connection counts as
"couldn't check": the buyer keeps access on their last successful check for up
to 30 days (`LICENSE_GRACE_MS`), a newly entered key stays saved and is checked
again later, and the popup doesn't switch subtitles off.

**Why:** until 2.1, any 500 from the server (it answers database errors with
`valid: false`) removed access at once. A buyer saw "Your free trial has
ended", had subtitles switched off, or was told a key they had just bought was
wrong. On 2026-12-19 a clock-skew error made the first request after a cold
start fail, which showed how easily that can happen.

**Cost:** a refunded buyer keeps access up to 30 days longer if the server is
failing throughout; refunds still take effect on the next good answer.

**Decided by:** the product owner (asked for the fix); Claude (30 days, which
answers count as a clear no).

## 2026-12-19: Usage dashboard at cheng.build/lingon/stats

The owner reads the usage stats on a page on their own site
(`cheng.build/lingon/stats`, in the portfolio repo). The page holds no keys and
no data; it asks for a password and sends it to the `usage-stats` edge
function, which compares it with the `USAGE_DASHBOARD_PASSWORD` secret and
returns only totals (daily installations by site and trial state, the last
7 days, the install-to-paid funnel), never a hash or a row. Only the
cheng.build origins and local development may call it.

**Why:** the owner wants to check the numbers from any device without
pasting SQL, and the portfolio already serves Lingon's pages. Keeping the
database key in Supabase means the website and Vercel never hold it.

**Decided by:** the product owner (a page, under cheng.build/lingon);
Claude (password plus totals-only function, CORS, the charts).

## 2026-12-19: Daily usage stats, on by default

Each installation sends one summary per day it was used, to Lingon's own
backend (`usage-report`, table `usage_days`): version, trial state, sites used,
and whether the popup was opened, Buy was clicked, or a video was opened after
the trial ended. The installation ID is stored hashed with a prefix (`lingon-usage:`), so
it shares no key with `license_activations`, which holds buyers' emails;
checkouts carry the same usage hash in Stripe metadata, so a purchase is linked
to its usage only through Stripe. Not called "anonymous": buyers can be matched. Pages send a "video opened" message while subtitles
are off, so locked-out viewers are counted. Settings → Share usage stats turns
it off and deletes what is not yet sent. Views `usage_daily_active`
and `usage_access_path` answer "how many really use Lingon" and "how many go
from trial to paying".

**Why:** the store's ~200 daily users count every enabled install, including
people whose trial ended, while under 20 have paid; Lingon sent nothing that
could tell them apart. A daily summary answers both questions with the least
data leaving the browser; per-event tracking would come close to a viewing
history, and a third-party service would add another processor to disclose.

**Risk accepted:** EU rules on reading and storing data on a device for
analytics usually call for consent. The owner chose on by default with a
switch to turn it off.

**Decided by:** the product owner (both questions answered, on by default,
locked-out pages report); Claude (daily summary over events or PostHog, the
fields, hooks, retry rule and views; spec `docs/specs/2026-12-19-usage-stats.md`).

## 2026-12-19: YouTube is a required permission (reverses "YouTube is opt-in")

YouTube is in `host_permissions` and its scripts load from the manifest, like
SVT Play and UR Play. The Enable on YouTube card, the Settings → YouTube row,
the runtime script registration and Chrome's site access request (2026-12-18)
are gone. An update removes the scripts 2.0 registered at runtime, so nothing
runs twice. To keep Lingon off YouTube, people press − on the subtitles
(remembered per site) or use Chrome's site access settings.

**Why:** people missed the Enable step, and Chrome's site access request only
shows in Chrome's new extensions menu, which in Chrome 159 is still behind the
`extensions-menu-access-control` flag (checked 2026-12-19), so for most people
it showed nothing. The opt-in protected existing users from being turned off by
a bigger warning, but the store's ~200 daily users are mostly installs whose
trial has ended; roughly 20–40 people actually use Lingon. Ships as 2.1 so the
update note explains it when people turn Lingon back on.

**Cost:** Chrome turns Lingon off for every existing user until they accept
"read and change your data on youtube.com". Everyone gets Lingon on YouTube
while subtitles are on, and hiding the overlay there still does not bring
YouTube's own captions back (2026-12-14).

**Decided by:** the product owner; static content scripts and the cleanup are
Claude's.

## 2026-12-18: Play/pause in the subtitle controls, centred with ‹ and ›

The controls row has three groups: ↺ and ↺ 0.75× on the left, ‹ play/pause ›
in the centre, Explain on the right. Play/pause shows what a click will do (❚❚
while playing, ▶ while paused) and follows the video however it was paused.
The centre group stays under the middle of the subtitle, whatever is on either
side.

**Why:** people studying pause often to read a line, and on SVT Play and UR
Play the player's own play button sits in a bar that hides itself. ‹ ❚❚ › is
the shape people know from media players.

This keeps the controls always visible in the box, the opposite direction to
the parked "All controls outside the box" idea in `docs/ideas.md`; that idea
now has to make room for play/pause if it is picked up.

**Decided by:** the product owner (play/pause at the bottom centre between ‹
and ›, in 2.0.6); Claude (↺ and ↺ 0.75× together on the left, icons and
labels).

## 2026-12-18: Chrome asks for YouTube access on YouTube pages

Until YouTube access is granted, the background adds Chrome's site access
request (`chrome.permissions.addHostAccessRequest`, pattern
`https://www.youtube.com/*`) to every tab that finishes loading, and to every
open tab on install, update and browser start. Chrome only shows it on YouTube
pages, so Lingon needs no tab URLs. Allow grants the same permission as the
popup's Enable button. Turning YouTube off (Settings or Chrome's site access)
sets `youtubeAccessDeclined`, and Lingon stops asking until it is turned on
again. Chrome's refusals (rate limiting, "already has access") are ignored.

**Why:** people opening YouTube saw nothing happen and never found the popup's
"Enable on YouTube" card. A one-time note in the SVT/UR overlay (reaches only
SVT/UR users) and a page opened after install (against the "no welcome
message" decision of 2026-12-17) were considered.

**Decided by:** the product owner (Chrome's request over the other two); the
declined flag and when the request is added proposed by Claude.

## 2026-12-17: A What's new link at the bottom of the popup

The popup ends with a footer line, "Lingon 2.0.4 · What's new", styled like
the Settings footer and shown to everyone. The link opens the What's new page
and, like reading the notes panel, clears the NEW badge and the update note.
Nothing opens by itself, and new installs still get no badge or note; the
notes stay written for people updating, with no separate welcome message.

**Why:** new installs had no way to What's new except the Settings footer.
The product owner wants new users to see that Lingon is actively worked on.
A header icon was considered (less noticed, no version) and so was opening
the notes on a first visit (in the way, and the notes talk about changes).

**Decided by:** the product owner (the link, its place in the popup); the
footer form proposed by Claude.

## 2026-12-17: YouTube tracks: the words decide the language, not the label

This amends "The subtitle language comes from the selected track"
(2026-12-14). YouTube labels a track with the language the uploader set for
the video, not the language of its words: SVT's trailer for "Bara sex" has
only "English (auto-generated)" captions that are Swedish, so Lingon
translated them as English and passed most words through untranslated. Now,
when a YouTube track loads, Chrome's on-device language detector reads up to
2,000 characters of it, and if it is at least 90% sure of another language,
that language is the translation source. A single line is not enough
(Swedish reads as Norwegian), so short tracks keep their label. SVT Play and
UR Play tracks are not checked; they are always Swedish. The text never
leaves the computer. The popup's track list then names the detected language
("Swedish (auto-generated)"). YouTube's ">>" speaker-change marks become a new
line starting with "–", the way SVT's own subtitles mark a new speaker, so they
no longer show in both lines.

**Why:** the product owner found Swedish YouTube subtitles "translated" into
Chinese with only "till" changed.

**Decided by:** the product owner reported it; the fix proposed by Claude.

## 2026-12-17: Say so in the overlay while a translation model downloads

The first translation into a language makes Chrome download that language
pair's model. Until now the overlay showed only the original line meanwhile,
which looked broken. Now the translation line shows "Downloading the Swedish →
English translation model… 42%" in a quieter style, and "Couldn't download …
Check your connection." if the download fails. It only appears while a subtitle
is on screen and the translation is shown; a translation replaces it. Cues that
arrive during the download wait for it instead of starting their own.

No "Download" button is needed: Chrome's docs say `Translator.create()` needs a
user click when a model must be downloaded, but in a fresh Chrome 159 profile
Lingon's background worker downloaded Swedish → English without one
(`availability()` went from "downloadable" to "available").

**Why:** the product owner asked whether new users are told why translation
is not working yet; they were not.

**Decided by:** the product owner (to add it); wording, placement and the
click check proposed by Claude.

## 2026-12-16: A sage icon, drawn from the product owner's sketch

The blue gradient icon with a sparkle and 文 is replaced (2.0.2) by 文 resting
on a long line with a short line to its left: text on a subtitle line. It is
drawn in sage (#6f8f72, the lingonberry leaf) on a transparent background.

- A transparent icon has to show on light and dark Chrome themes, and Chrome
  can't switch an extension's icon by theme. Black lines vanish on dark
  toolbars and white ones on light, so the colour sits in the middle: sage
  clears 3:1 on white (3.6), light toolbars (3.2), dark toolbars (3.4) and the
  dark extensions page (4.5). The product owner chose it over bright and dusty
  lingonberry reds as the quieter option; grey was ruled out because Chrome
  shows inactive extensions in grey.
- The 128 px icon follows Chrome's guideline (96 px of artwork, 16 px
  transparent padding).
- 16 and 32 px are a separate drawing on the 16-pixel grid. 32 px is new: on
  high-density screens Chrome had been enlarging the 16 px icon.
- Source and generator: `icons/source/make-icons.py` (needs rsvg-convert).

**Decided by:** the product owner (subtitle lines and 文, the layout in their
sketch, no tile, sage); Claude (drawing, sizes, 文 15% larger than the sketch,
the contrast check).

## 2026-12-16: A small tree in the popup for the holidays

From 1 December to Tjugondag Knut (13 January) a small drawn tree sits after
"Lingon" in the popup header, in the confetti's green. It is decoration only
(hidden from screen readers) and checks the date itself, because a shipped
version can't be changed without another release; it comes back each
December. Drawn rather than the 🎄 emoji, which looks different on every
system. Over the same dates, nine pale six-armed snowflakes (the icon set's
Snowflake) drift and turn behind the header only, so the controls below stay
calm; hidden from screen readers and off for reduced motion.

**Decided by:** the product owner (the tree, its size, the snow); Claude
(dates, drawing, how light the snow is).

## 2026-12-16: After paying: one text page for every version, then Lingon's own page

The `checkout-success` page (plain text: Supabase serves HTML from its own
domain as text, so it can't have buttons) now says Lingon unlocks itself,
then tells anyone on an older version, or whose Lingon didn't unlock, to paste
the key under "Already purchased?". One wording works for 1.8 and 2.0, so it
doesn't wait for 1.8 users to update (this replaces the plan to switch the
wording a week after 2.0).

From 2.0.1, once the license has activated itself, the background replaces
that tab with `purchased.html`: "Lingon is unlocked", the key with a copy
button, and a short confetti in lingonberry reds and leaf greens (skipped with
reduced motion). It is the one place the pages use colour beyond red for
errors: the product owner wanted the moment to feel like a celebration. It only
does so while the buyer is still on the success page.

**Why:** the product owner wanted a warmer, clearer moment after paying and a
way to copy the key; the extension's own page is the only place that can have
them without a separate website.

**Decided by:** the product owner (wording, copy button, confetti); the
extension-page approach proposed by Claude.

## 2026-12-16: Popup: honest status, a quiet trial, square and monochrome

After a design critique of the popup (`.impeccable/critique/`):
- **Status messages report what happened.** A language change shows
  "Preparing German…" until the background answers, then "Translating into
  German" or an error; it no longer claims success after a 2-second timer.
  Each message sits under the control it is about, is announced to screen
  readers, and a success clears after 3 seconds.
- **The trial is quiet until its last day.** On most days it is a line below
  the controls with an outlined Buy button. In the last 24 hours it moves to
  the top with a solid Buy button and says when subtitles will stop. Licensed
  users see "Lifetime license" at the bottom.
- **License key entry is a real form**: labelled, Enter submits, and the
  hint says the key was shown on the page after paying (it is not in any
  email).
- **One look:** square corners, a 2px black keyboard focus outline, borders
  and the off toggle at 3:1 contrast, no knob shadow, language names instead
  of flags (flags misnamed languages: a US flag for English, India's for
  five). "Track" is now "Original subtitles", placed below "Translate to" so
  nothing moves when the track list arrives.

**Why:** the popup scored 25/40; fake success messages, a thin paywall and
faint focus were the main problems. The trial card on top of every open sold
before it helped.

**Decided by:** the product owner chose the order and scope from Claude's
critique; the copy and layout details are Claude's.

## 2026-12-16: Patch versions update quietly

A patch version (2.0 → 2.0.1) shows no "Lingon updated" note, no NEW badge
and no new What's new entry; What's new keeps showing its release (2.0).
Only a change in the first two numbers (2.0 → 2.1) announces an update.
Someone coming from an older release (1.8 → 2.0.1) still sees that release's
notes. The newest changelog entry is the release, not the patch.

**Why:** the 7-day trial shipped days after the "Christmas update" (2.0). A
normal 2.1 would have replaced the Christmas notes and shown everyone the
update note again for a change that mostly matters to new installs.

**Decided by:** the product owner, on Claude's recommendation.

## 2026-12-16: The free trial is 7 days and starts at first use

The trial was 3 days from installation. It is now 7 days, counted from the
first time Lingon shows subtitles on a video. Until then the popup says
"7-day free trial · Starts when you watch". Installations that already
have a start date keep it, so their trial now ends 7 days after install;
anyone who installed 3 to 7 days ago gets access back. AI explanations use the
same start and length, checked by the extension, the `explain-subtitle`
function and the database (`20261216000000_ai_trial_seven_days.sql`); a test
keeps the three in step.

**Why:** people often install Lingon and watch later, at the weekend. A
3-day clock from install ran out before they had really tried it. A week
covers one full cycle of watching.

**Decided by:** the product owner, on Claude's recommendation (7 days); first
use as the start was the product owner's call.

## 2026-12-14: Hiding subtitles in the video is remembered per site

Buttons in the overlay hide the translation line or the whole overlay. A
hidden overlay leaves a small "Show subtitles" button in a corner of the
player. Both states are remembered like a streaming service's CC setting:
"translation hidden" applies on every site, "overlay hidden" is remembered per
site (SVT Play, UR Play, YouTube). These are display settings only. Subtitles
keep loading so the overlay returns instantly, but nothing is translated while
it is hidden. On YouTube, hiding the overlay does not bring YouTube's own
captions back. The popup toggle remains the on/off switch for Lingon.

**Why:** people use the sites differently. Hiding Lingon for casual YouTube
viewing should not hide it on SVT, where people come to study. Hiding the
translation is a study preference, so it follows the user everywhere.

**Decided by:** the product owner (lasting, per site); per-site scope proposed
by Claude.

## 2026-12-14: Agent instructions live in AGENTS.md

`AGENTS.md` holds the instructions for coding agents; `CLAUDE.md` only imports
it (`@AGENTS.md`).

**Why:** AGENTS.md is read by several coding agents (the repo also has Cursor
settings), while Claude Code reads CLAUDE.md. One file keeps them from drifting
apart.

**Decided by:** proposed by Claude.

## 2026-12-14: Subtitles start on for new installs only

New installs save `subtitlesEnabled: true`. Updates leave the saved value alone,
so existing users who never touched the toggle stay off.

**Why:** with the toggle off, a new user's first video shows nothing and Lingon
looks broken. Existing users should not see Lingon appear on its own after an
update. Every start-up path also checks the toggle; the page-load path used to
skip that check.

**Decided by:** the product owner, on Claude's recommendation.

## 2026-12-14: The subtitle language comes from the selected track

The translation source language is taken from the subtitle track instead of
being fixed to Swedish. SVT Play and UR Play tracks are Swedish; YouTube tracks
carry their own language code. When the original is already in the translation
language, only the original is shown. AI explanations are told the subtitle
language; requests without one are treated as Swedish so older versions keep
working.

**Why:** YouTube support is meant for learners of any language, not only
Swedish.

**Decided by:** the product owner.

## 2026-12-14: YouTube captions are read through the page's player

`youtube-bridge.js` runs in YouTube's page context to read the caption track
list. It first downloads a track directly. When YouTube refuses (an empty
answer, because the request lacks the player's own token), it asks the player
to load the track and keeps a copy of the player's download. While Lingon shows
a YouTube track, YouTube's own caption window is hidden.

Lingon prefers human captions in the spoken language, then auto-generated
captions, then other tracks. Only `youtube.com/watch` and `/live` pages are
supported.

**Why:** caption tracks are only visible inside the page, and YouTube
increasingly rejects caption downloads that do not come from its player.

**Decided by:** proposed by Claude. The player commands used (`setOption`,
`getOption`, `loadModule`) are not documented by YouTube and may change.

---

## YouTube is opt-in (2026-12-15)

YouTube is an optional host permission, not a content script match. Adding
it to the manifest would grow the install warning, and Chrome turns an
extension off for every existing user until they accept a bigger warning.
People enable YouTube from the popup ("Enable on YouTube", shown on YouTube
pages) or Settings → YouTube; the background then registers the YouTube
scripts with `chrome.scripting` and reloads that tab. Removing the permission
unregisters them. The `scripting` permission carries no warning. A test checks
the manifest so YouTube isn't added back as a static match by accident.

## Purchases activate themselves; payment stays in a Stripe tab (2026-12-15)

After paying, the buyer lands on the `checkout-success` page. The background
worker sees that tab (the licensing API host permission allows it, no "tabs"
permission needed), fetches the same page with `format=json` and activates the
key. It also reads the key from the old plain-text page, so the extension
works before or after the function is deployed. A browser that already has a
working license is left alone. The page still shows the key for reinstalls.

Paying inside the popup was rejected: extensions can't load Stripe.js (no
remote code), the popup closes when it loses focus (bank app, 3D Secure,
password manager), and Apple Pay doesn't work there. Apple Pay and Google Pay
are on in Stripe's payment method settings and show on Stripe's page.

## Asking for reviews and feedback (2026-12-14)

Feedback goes to a Tally form (`FEEDBACK_URL` in `src/data/feedback.ts`); the
form gets the Lingon version through a hidden field named `version`. A card
in the popup, "Enjoying Lingon?", asks for a store review once someone has
watched 2 hours across at least 3 days (from the local statistics, so never
with tracking off). Rules, in `src/data/review-prompt.ts`:
- Review and feedback are offered to everyone alike; no asking "do you like
  it?" first and sending only happy people to the store (review gating).
- No reward for a rating (Chrome Web Store policy).
- Choosing review or feedback ends it. "Not now" asks once more after 60
  days, then never. Never shown on the video.
Settings always has "Rate Lingon", and "Send feedback" once the form is set.

## Short "Good to know" instead of a how-to guide (2026-12-14)

The long "How to use Lingon" section in Settings was replaced by five tips the
screen can't show: turning off SVT/UR's own subtitles, the drag/resize/reset
gestures, Show subtitles, YouTube auto-caption quality, and that Explain sends
the subtitle to OpenAI only when used. Buttons explain themselves with
tooltips. Why: nobody reads a long guide; the privacy note must stay findable.

## Pages look: simple, in the spirit of Are.na (2026-12-14)

The popup, Statistics, Settings and What's new share one look: white, monochrome
(near-black text, grey secondary text, black for buttons and active states),
hairline borders, no shadows or gradients, square corners and quiet type.
Shared base styles live in `src/pages.css`. Red is kept only for errors and
destructive actions. The subtitle overlay on the video keeps its own style.

## Changelog entries: at most four changes (2026-12-14)

Each version lists at most the four changes users will notice most; a test
enforces it. Leave out changes new users never see (such as install defaults)
and small fixes.

## Tell updated users in the overlay, not with a new tab (2026-12-14)

After an update, a one-time "Lingon updated to X · What's new · ×" note
appears just above the subtitles the next time they show. What's new opens
`whats-new.html`. Dismissing it in one tab dismisses it everywhere, and
reading the popup's "What's new" counts too. The toolbar NEW badge is kept.
What's new (page and popup) shows only the current version, even for someone
skipping versions (decided 2026-12-15): one short list is read, a history isn't.
Settings links to the page from its footer.

Why: the badge alone is easy to miss (unpinned icon, lost on browser restart).
Opening a tab automatically interrupts people who are mid-video. The note
reaches people where the changes are, and costs one click to dismiss.

## Explain is held back from 2.0 (2026-12-14)

AI explanations are not ready, so 2.0 ships without them. The code and its
tests stay in the repo; the extension just doesn't load it. A test
(`src/changelog.test.js`) checks the manifest so it isn't switched on by
accident; update that test when turning it on.

To turn Explain on in a release:
1. Add `"subtitle-explanations.js"` back to the content script `js` list in
   `src/manifest.json`, before `content.js`.
2. Copy it again in `vite.config.ts`
   (`copyFileSync("src/subtitle-explanations.js", ...)`).
3. Add its tip back to "Good to know" in `src/settings.tsx` (the subtitle is
   sent to OpenAI only when Explain is chosen) and update `README.md`.
4. Deploy the AI migration and the `explain-subtitle` function first.
5. Add it to the changelog entry.

## Release history note (checked 2026-12-14)

The Chrome Web Store version 1.8 does **not** include AI explanations: the
published package has no `subtitle-explanations.js` and no explanation code.
The git commit "Release v1.8" does include them, so git and the store differ.
Explain is also held back from 2.0 (see below).

## Recorded from earlier work

These were decided before this log existed and are documented in `README.md`.

- **Subtitle text stays private.** Activity tracking never stores subtitle text,
  and subtitle text is sent to the server and OpenAI only when the user presses
  Explain (with `store: false`).
- **AI explanations are trial-only for now.** 20 new requests per installation
  per UTC day, plus a shared daily cap of 1,000. Lifetime subtitle licenses do
  not include AI access; a separate AI subscription is planned.
- **Anonymous installation identities.** The edge functions run without JWT
  verification because the extension has no user accounts yet. This means
  trials can be reset; account-based entitlements are needed for the
  subscription.
