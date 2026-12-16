# Release checklist

Work through this in order for every Chrome Web Store release.

## 1. Before building

- [ ] `develop` has everything for the release, and `bun test` and
      `bun run check` pass.
- [ ] Bump `"version"` in `src/manifest.json`. The Web Store rejects a version
      it has already seen, and `bun run package` overwrites a zip with the same
      version. A patch (`2.0.1`) updates quietly and needs no changelog entry;
      a release (`2.1`) gets the note, the badge and the entry below.
- [ ] Add an entry at the **top** of `src/data/changelog.ts` with the new
      version, the release date and at most four user-facing changes. Give it
      a `title` (a name like "Christmas update"), a one-sentence `intro`, and
      for each change a short `title`, an optional `emoji` and one friendly
      sentence; the What's new page shows them big. Updated users get
      a note above their subtitles linking to the What's new page, which shows
      only this version's entry. `bun test` fails until the first
      entry matches the manifest version.
- [ ] Update `README.md` and, if a tip changed, the "Good to know" list in
      `src/settings.tsx`.
- [ ] `FEEDBACK_URL` in `src/data/feedback.ts` is set to the Tally form; while
      it is empty the "Send feedback" links are hidden. The form has a hidden
      field named `version`.

## 2. Check for permission changes

- [ ] Compare `permissions`, `host_permissions` and content script `matches` in
      `src/manifest.json` with the last release
      (`git diff main -- src/manifest.json`).
- [ ] If any of them grew, Chrome disables the extension for existing users
      until they accept the new warning. Decide whether that is acceptable, and
      say why in the store listing or changelog.

## 3. Backend (only if `supabase/` changed)

- [ ] Deploy migrations **before** the functions that depend on them:
      `supabase db push`.
- [ ] Deploy each changed function: `supabase functions deploy <name>`.
- [ ] Set any new secrets: `supabase secrets set NAME=value`. Never put secrets
      in a `VITE_` variable or in the extension.
- [ ] A deployed function must keep working for users still on the previous
      extension version, since Chrome updates extensions gradually.

## 4. Build and test the package

- [ ] `bun run package`. This builds `dist/` and writes
      `release/v<version>.zip`.
- [ ] Load `dist/` unpacked in a clean Chrome profile and check:
  - [ ] a video on SVT Play, UR Play and YouTube shows subtitles and
        translation; on YouTube, "Enable on YouTube" in the popup asks Chrome
        for access, reloads the tab and Lingon starts, and Settings → YouTube
        → Turn off stops it
  - [ ] updating from the previous zip does not show a new permission
        warning or turn Lingon off
  - [ ] switching tracks and translation language in the popup
  - [ ] Replay, Replay 0.75x, previous/next, 文A and −
  - [ ] Explain is absent unless this release turns it on (see
        `docs/decisions.md`)
  - [ ] after an update (load the previous zip, then this one), the
        "Lingon updated to …" note appears above the subtitles, What's new
        opens this version's notes, and × dismisses it in every tab
  - [ ] the trial or license state shown in the popup is right

## 5. Publish

- [ ] Upload `release/v<version>.zip` in the Chrome Web Store developer
      dashboard and update the listing text and screenshots if features
      changed.
- [ ] Commit as `Release v<version>: <summary>`, merge `develop` into `main`
      and push.
