# SVT Play English Subtitles Extension

A Chrome extension that automatically detects videos on SVT Play and provides English subtitles by translating Swedish subtitles in real-time.

## [Chrome web store](https://chromewebstore.google.com/detail/subtitle-translate-svt-pl/nbdjcajgdikaielcldjkobcajaehllee)

## Features

- **Automatic Video Detection**: Detects video elements on SVT Play pages using MutationObserver
- **Real-time Translation**: Uses Chrome's built-in Translator API to translate Swedish subtitles to English
- **Smart Caching**: Caches translated subtitles to improve performance and reduce API calls
- **SPA Navigation Support**: Handles single-page application navigation to detect videos on page changes
- **User-friendly Interface**: Simple popup interface to enable/disable subtitles and select subtitle tracks
- **Position Memory**: Remembers subtitle position preferences
- **Private Learning Activity**: Tracks watch time, translation practice, streaks,
  and recent videos in a local dashboard

## SVT news and other svt.se videos

Lingon also works on the videos inside svt.se articles (news, sport, regional
pages). The address of an article doesn't name its video, so Lingon follows the
video the SVT player starts; start another video on the page and Lingon switches
to it. SVT's own captions are hidden while Lingon shows subtitles there, since
news clips start with them on. In narrow players, such as the tall phone-style
clips, the text is smaller and uses nearly the whole width. They count as SVT in
watch history and usage stats.

## YouTube

Lingon works on YouTube from the start, like SVT Play and UR Play. To keep it off
YouTube, press **−** on the subtitles there (remembered for YouTube only), or limit
Lingon's site access for youtube.com in Chrome's extension settings.

Lingon works on YouTube watch pages (`youtube.com/watch` and `/live`) in any
language that has captions, including auto-generated ones. The subtitle's language
comes from the selected track, and translation uses that language as the source
(SVT Play and UR Play remain Swedish). YouTube sometimes labels a track with the
wrong language, so Lingon checks the words on the computer and goes by them when it
is sure, and lists the track under that language. YouTube's ">>" speaker-change marks
are shown as a new line starting with a dash, as on SVT Play. When the captions are already in the chosen
translation language, only the original line is shown. Lingon prefers human
captions in the spoken language, then auto-generated captions, and hides YouTube's
own caption window while it shows subtitles. Overlays pause during ads.

`youtube-bridge.js` runs in the page's own context because caption tracks live on
YouTube's player object. YouTube often refuses caption downloads that lack the
player's own token, so the bridge keeps copies of caption responses the player
fetches and, when needed, asks the player to load the selected track.

## Learning Activity Dashboard

Lingon displays Swedish above the selected translation by default. In Settings,
choose **Subtitle layout → Side by side** to place Swedish on the left and the
translation on the right, aligned at the top. Narrow players or large text
automatically fall back to stacked without changing the saved preference.
Layout changes apply immediately to open videos. Both layouts use one horizontally
centered subtitle block. Select text in either language to copy words or phrases.
Drag the empty area around the text up or down to adjust its height, or double-click
that area to reset it to the bottom. Turn off the built-in subtitles in the SVT Play or UR Play
player to prevent duplicates, then enable **Bilingual subtitles** in Lingon.
Settings has a short **Good to know** list of tips. Both lines resize together;
Swedish remains visible while translation loads or if translation fails.
The first translation into a language makes Chrome download a translation model; until it is
ready, the translation line shows the download progress.
The controls under the subtitle are in three groups. On the left, **↺** replays the current line
and **↺ 0.75×** replays it at 0.75×, restoring the player's previous speed when the sentence ends
or playback is interrupted. In the centre, **‹ ❚❚ ›** jumps to the previous line, pauses or plays
the video, or jumps to the next line; jumping resumes playback. Play/pause follows the video however
it was paused, including from the player's own controls. Track boundaries are disabled; navigation
does not increase replay counts. Explain, when it is on, sits on the right.
Two display controls sit on the subtitle block's top-right corner, shown while you hover over or
focus the block: **文A** shows or hides the translation line, and **−** hides the subtitles.
文A has a line through it while the translation is hidden. Other buttons are white when available
and yellow when hovered or on, such as ↺ 0.75× while a slow replay runs. A hidden overlay leaves a
**Show subtitles** button in the top-right corner of the player, which appears whenever you move
over or tap the player. A hidden translation is remembered on every site; hidden subtitles are
remembered per site (SVT Play, UR Play, YouTube), like a CC setting. Subtitles keep loading while
hidden, but nothing is translated until they are shown again.

### AI explanations (not released yet)

AI explanations are built but held back from releases: the extension does not load
`src/subtitle-explanations.js` (see `docs/decisions.md`). When released, **Explain** opens an AI explanation of the current Swedish sentence. Select a word or phrase
in either language, then choose **Explain selection** for a focused explanation in context.
Selecting text pauses playback; requesting an explanation also pauses it. Resume using the
player when ready. Both actions use a compact panel with meaning, vocabulary/grammar, and
an example in the chosen translation language. Only an explicit Explain click sends subtitle
text to the server and OpenAI. Explanations are cached in memory for repeated requests.

The free trial is **7 days from the first time Lingon shows subtitles**, not from installation,
so nobody loses trial days before they use it. Installations that already started a trial keep
their original start date, now with 7 days.
After buying a lifetime license, Lingon unlocks itself in the browser it was bought from: the
background worker notices Stripe's return to the `checkout-success` page and activates the key
shown there, then replaces that plain-text page with Lingon's own thank-you page
(`purchased.html`: the key with a copy button). Both pages show the key, for reinstalling,
another browser or Lingon 1.8, which can't unlock itself ("Already purchased?" in the popup).
The `checkout-success` text lives in `supabase/functions/_shared/success-page.ts`; it is plain
text because Supabase serves HTML from its own domain as text.
AI explanations are trial-only for now, capped at 20 new requests per installation per UTC
day. Lifetime subtitle licenses keep their existing subtitle access but do not extend AI
access; a separate AI subscription will be added later.

### AI explanation backend

The `explain-subtitle` Supabase Edge Function uses `gpt-4.1-mini` through the Responses API.
Set the server secret `OPENAI_API_KEY`; optionally set `OPENAI_EXPLANATION_MODEL` to change
the model. Never expose the key through a `VITE_` variable or package it with the extension.
The local root `.env` is ignored by Git and is not uploaded automatically.

Deploy migrations `20260930000000_ai_explanation_trials.sql` and
`20261216000000_ai_trial_seven_days.sql` (7-day trial) before the function. It records
the earliest trial start for an installation and atomically enforces both the 20-request daily
allowance and a shared 1,000-request daily cap. Only the service role can call the allowance
function. Failed provider attempts consume an allowance to bound retries and cost. The
function intentionally disables JWT verification because the current extension uses anonymous
installation identities rather than Supabase Auth.

These anonymous trials can be reset by creating a new installation identity. The shared cap
bounds spending but does not prevent one actor from exhausting the allowance. Account-based
entitlements are needed for the upcoming subscription. Neither trial tables nor quota tables
store subtitle text; OpenAI requests set `store: false`.

After about two hours of use across three days, the popup asks once for a Chrome Web Store
review, next to a feedback link; **Not now** asks again only once, after 60 days. Settings
always has **Rate Lingon** and **Send feedback**.

Open the extension popup and select the **chart icon** for Statistics or the
**gear icon** for Settings. The popup's last line shows the version and a **What's new**
link to the latest release notes. Statistics focuses on listening time, practice streaks,
and sentence replays. Both replay buttons contribute to one count after playback
successfully starts. View daily counts in the 14-day chart and per-programme counts
in recent practice. Replay counts start with this update; earlier replays are unavailable.
Tracking can be paused in Settings, and replay totals are included in export and clear history.
Viewing history is stored only in Chrome on the current device.
Settings includes controls to pause tracking, export the data as JSON, or clear it.

Separately, Lingon sends one usage summary per day it was used, the next time it
runs: Lingon's version, the trial state (not started, running, ended or paid),
which sites it was used on (SVT, UR Play, YouTube), and whether the popup was
opened, Buy was clicked, or a video was opened after the trial ended. It is sent with
the random installation ID, which the server stores only hashed, and differently from
the license tables, so the two can't be joined. It never includes a name, email, URL,
video or programme, subtitle text or watch time. A checkout started from Lingon carries
the same hash in Stripe, so a purchase is linked to its installation's usage; this is
how the trial-to-paid path is counted. **Settings → Share usage stats** turns it off
and deletes anything not yet sent.

Watch time is based on actual playback time, excluding pauses, buffering, and
seeking. Lingon never stores subtitle text as part of activity tracking.

## How It Works

### Video Detection

1. The extension monitors the DOM for video elements using MutationObserver
2. When a video is detected on an SVT Play page, it automatically initializes the subtitle system
3. The system handles SPA navigation by listening to history changes and DOM mutations

### Subtitle Processing

1. Fetches available Swedish subtitle tracks from SVT's API
2. Downloads and parses WebVTT subtitle files
3. Translates subtitle text using Chrome's Translator API
4. Caches translations to improve performance

### Display System

1. Creates an overlay container positioned over the video
2. Synchronizes subtitle display with video playback time
3. Updates subtitles in real-time as the video plays

## Installation

### Development Setup

1. Clone this repository
2. Install dependencies:

   ```bash
   bun install
   ```

3. Build the popup:

   ```bash
   bun run build
   ```

4. Load the extension in Chrome:
   - Open Chrome and go to `chrome://extensions/`
   - Enable "Developer mode"
   - Click "Load unpacked" and select the project directory

### Production Installation

1. Download the latest release
2. Extract the files
3. Load the extension in Chrome as described above

## Usage

1. Navigate to any video on SVT Play (e.g., `https://www.svtplay.se/video/...`)
2. Click the extension icon in your browser toolbar
3. Turn on **Bilingual subtitles** and choose a language under **Translate to**
4. If the video has more than one subtitle track, choose one under **Original subtitles**
5. Subtitles will appear overlaid on the video and update in real-time

## Technical Details

### Architecture

- **Content Script** (`content.js`): Handles video detection, subtitle display, and user interaction
- **Background Script** (`background.js`): Manages subtitle fetching, translation, and caching
- **Popup** (`popup.tsx`): React-based user interface for controlling the extension

### Key Components

#### Video Detection System

```javascript
// Uses MutationObserver to detect video elements
const videoObserver = new MutationObserver((mutations) => {
  // Check for new video elements and initialize subtitle system
});
```

#### Subtitle Translation

```javascript
// Uses Chrome's Translator API for real-time translation
const translator = await Translator.create({
  sourceLanguage: "sv",
  targetLanguage: "en",
});
```

#### Caching System

```javascript
// Caches translated subtitles to improve performance
const subtitleCache = {};
const cacheKey = `${videoId}:${subtitleIndex}`;
```

### Permissions

The extension requires the following permissions:

- `storage`: To save user preferences
- `activeTab`: To interact with the current tab
- `scripting`: To inject content scripts
- `host_permissions`: Access to SVT Play and video.svt.se domains

## Development

### Building

```bash
# Build the popup
bun run build

# Watch for changes during development
bun run dev
```

### File Structure

```
svt_play_subtitle/
├── content.js          # Content script for video detection and subtitle display
├── background.js       # Background script for subtitle processing
├── popup.tsx          # React popup component
├── popup.js           # Built popup (generated)
├── popup.html         # Popup HTML template
├── styles.css         # Styling for popup and subtitles
├── manifest.json      # Extension manifest
└── icons/             # Extension icons
```

### Debugging

1. Open Chrome DevTools
2. Go to the "Console" tab
3. Look for log messages from the extension:
   - "SVT Play Subtitle Extension loaded"
   - "Video detected"
   - "Subtitle system initialized successfully"

## Troubleshooting

### Common Issues

1. **Subtitles not appearing**:

   - Check if the video has Swedish subtitles available
   - Ensure the extension is enabled for the current site
   - Check the browser console for error messages

2. **Translation not working**:

   - Verify that Chrome's Translator API is available
   - Check if the extension has the necessary permissions

3. **Performance issues**:
   - The extension caches translations to improve performance
   - Clear the extension's storage if you experience issues

### Error Messages

- "No subtitles available": The video doesn't have Swedish subtitles
- "Translator not available": Chrome's Translator API is not accessible
- "Video not ready": The video element hasn't loaded metadata yet

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

This project is licensed under the MIT License - see the LICENSE file for details.

## Acknowledgments

- SVT Play for providing the video content and subtitle data
- Chrome's Translator API for real-time translation capabilities
- The React team for the popup interface framework
