import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};

// Patch releases (2.0 → 2.0.1) update quietly, so a fix shipped days after a
// big release doesn't replace its What's new notes or show the update note again.
function updateTo(version, previousVersion) {
  let onInstalled;
  const writes = [];
  const badges = [];
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, URLSearchParams, crypto,
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: {
        onMessage: { addListener: noop },
        onInstalled: { addListener: (listener) => { onInstalled = listener; } },
        getManifest: () => ({ version }),
      },
      action: { setBadgeText: (badge) => badges.push(badge.text), setBadgeBackgroundColor: noop },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        session: { set: async () => {} },
        local: {
          get: async () => ({ licenseInstallationId: "x" }),
          set: async (value) => { writes.push(value); },
          remove: async (key) => { writes.push({ removed: key }); },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  onInstalled({ reason: "update", previousVersion });
  const notice = writes.find((value) => value.updateNotice);
  return { notice: notice?.updateNotice ?? null, showChangelog: Boolean(notice?.showChangelog), badges };
}

describe("quiet patch updates", () => {
  test("a patch on the same release shows nothing", () => {
    expect(updateTo("2.0.1", "2.0")).toEqual({ notice: null, showChangelog: false, badges: [] });
    expect(updateTo("2.0.2", "2.0.1")).toEqual({ notice: null, showChangelog: false, badges: [] });
  });

  test("coming from an older release still announces it", () => {
    expect(updateTo("2.0.1", "1.8")).toEqual({
      notice: { version: "2.0.1", previousVersion: "1.8" }, showChangelog: true, badges: ["NEW"],
    });
    expect(updateTo("2.1", "2.0.1").notice).toEqual({ version: "2.1", previousVersion: "2.0.1" });
  });
});
