# What's new link in the popup: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A footer line "Lingon <version> · What's new" at the bottom of the popup that opens the What's new page.

**Architecture:** A small `PopupFooter` component, rendered last in the popup. Its link calls the background's existing `openWhatsNew` action (opens the page, clears badge, overlay note and notes panel), then the popup closes.

**Tech Stack:** React 18 + Tailwind (popup), bun test with `react-dom/server`.

**Spec:** `docs/superpowers/specs/2026-12-17-popup-whats-new-link-design.md`

## Global Constraints

- Copy: `Lingon {version} · What’s new` (typographic apostrophe, as in the Settings footer).
- Style: `text-xs text-neutral-500`; the link `text-neutral-900 underline`.
- Always shown, whatever the trial or license state.
- Nothing opens on its own.

## Review Focus

- Long version strings (e.g. `2.0.10`) stay on one line in the 320 px popup: `whitespace-nowrap` on the footer.
- Keyboard users: the link is a real `<button type="button">`, so Tab and Enter work.
- If the background does not answer, the popup still closes (fire the message, then close).

---

### Task 1: PopupFooter component, wired into the popup

**Files:**
- Create: `src/components/PopupFooter.tsx`
- Create: `src/popup-footer.test.tsx`
- Modify: `src/popup.tsx` (render `<PopupFooter>` after the main content; add `openWhatsNew` handler)
- Modify: `docs/decisions.md`, `README.md`

**Interfaces:**
- Produces: `export default function PopupFooter({ version, onOpenWhatsNew }: { version: string; onOpenWhatsNew: () => void }): JSX.Element`

- [ ] **Step 1: Write the failing tests** in `src/popup-footer.test.tsx`:
  - `"shows the version and a What's new button"`: `renderToStaticMarkup(<PopupFooter version="2.0.4" onOpenWhatsNew={() => {}} />)` contains `Lingon 2.0.4` and `<button type="button"` and `What’s new`.
  - `"the button opens What's new"`: call `PopupFooter({ version: "2.0.4", onOpenWhatsNew })`, find the button element in the returned tree, call its `props.onClick()`, expect `onOpenWhatsNew` called once.
- [ ] **Step 2: Run** `bun test src/popup-footer.test.tsx`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `PopupFooter` per the interface and constraints.
- [ ] **Step 4: Run** `bun test src/popup-footer.test.tsx`. Expected: PASS.
- [ ] **Step 5: Wire into `src/popup.tsx`:** `const openWhatsNew = () => { void chrome.runtime.sendMessage({ action: "openWhatsNew" }).catch(() => undefined); window.close(); };` and render `<PopupFooter version={chrome.runtime.getManifest().version} onOpenWhatsNew={openWhatsNew} />` as the last child of the popup's root, with the sections' horizontal padding.
- [ ] **Step 6: Docs:** decision entry (2026-12-17, what/why/decided by); README line where What's new is described.
- [ ] **Step 7: Verify:** `bun test`, `bun run check`, `bun run build` all pass; open `dist/popup.html` in Chrome and see the footer.
- [ ] **Step 8: Commit** only if the product owner asks.
