# What's new link in the popup

## Why

New installs get no update badge, no overlay note and no notes panel, so the
only way to What's new is a link in the Settings footer. The product owner
wants new users to see that Lingon is actively worked on. The way to do that
is a What's new link in the popup, which every user opens.

## Goals and non-goals

- Goal: every user, new or updated, can reach What's new from the popup at
  any time.
- Non-goal: a welcome or tips message for first-time users. The current notes
  are written for people updating; that is accepted.
- Anti-goal: anything that gets in the way on a first visit, such as opening a
  panel or tab on its own.

## Approaches

- **A. Footer line at the bottom of the popup (chosen).** "Lingon 2.0.4 ·
  What's new", small and grey like the Settings footer. Always there, quiet,
  and the version number signals that Lingon is maintained. On a busy popup it
  sits below everything else.
- B. A third icon in the header next to Statistics and Settings. Compact, but
  an icon explains itself only on hover and does not show the version.
- C. Open the notes panel on a new user's first popup. Most visible, but it
  stands in the way on the first visit, and the notes talk about changes.

The product owner chose A.

## Design

- A `<footer>` at the bottom of the popup: `Lingon <manifest version> ·
  What's new`. Same type and colours as the Settings footer (`text-xs
  text-neutral-500`, the link `text-neutral-900 underline`). It uses the same
  padding as the popup's other sections. It is always shown, whatever the
  trial or license state.
- "What's new" is a button styled as a link. It sends `openWhatsNew` to the
  background, which already opens `whats-new.html` in a tab, clears the NEW
  badge, the overlay note and the popup's notes panel. The popup then closes,
  like the Statistics and Settings buttons.
- A test covers the popup footer: it shows the manifest version, and clicking
  "What's new" sends `openWhatsNew`.
- `docs/decisions.md` gets an entry; `README.md` mentions the link where it
  describes What's new.

## Left to the builder

- Exact spacing, as long as it matches the popup's existing sections.
- How to test the popup (no popup test exists yet): render it, or test a
  small extracted component.
