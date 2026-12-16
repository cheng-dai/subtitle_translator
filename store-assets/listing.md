# Chrome Web Store listing

The name and summary come from `src/manifest.json` (`name`, `description`,
summary at most 132 characters) and change only with a new upload. The
description below is pasted into the developer dashboard.

## Summary (manifest `description`)

Swedish subtitles with your language underneath on SVT Play, UR Play and YouTube, translated right on your computer.

## Description

Understand Swedish videos.

Lingon shows the Swedish subtitle with your own language right underneath, on SVT Play, UR Play and YouTube. It's translated right on your computer, so there's no waiting.

• Replay a line, or hear it again at 0.75× speed
• Hide the translation to test yourself
• On YouTube, any language with subtitles

Free for 7 days from your first video, then a one-time lifetime license.
Needs a recent version of Chrome on a computer.

Lingon is not affiliated with SVT, UR or YouTube.

## Small promo tile

`promo-tile-440x280.png`: the sage icon, "Lingon" and "Learn Swedish from
what you watch" on pale sage (#eef2ec), soft enough for the store's light and
dark themes. Upload under Store listing → Graphic assets → Small
promo tile; without one the store shows the icon on a plain white card.
Set in Albert Sans (SIL Open Font License; the font and its licence are in
`source/fonts/`). Source: `source/promo-tile.html`, rendered at 440×280 with
headless Chrome from `store-assets/`:
`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new
--hide-scrollbars --allow-file-access-from-files --force-device-scale-factor=1
--virtual-time-budget=3000 --window-size=440,280
--screenshot="$PWD/promo-tile-440x280.png" "file://$PWD/source/promo-tile.html"`

## Screenshots

`screenshot-1.png` (intro), `screenshot-2.png` (SVT Play),
`screenshot-3.png` (YouTube), in that order. Source in `source/`.
