import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
const noop = () => {};
const YOUTUBE = "https://www.youtube.com/*";

function fixture({ registered = [], unregisterFails = false } = {}) {
  const calls = { unregistered: [] };
  const storage = { youtubeAccessDeclined: true };
  let onInstalled;
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, URLSearchParams, crypto,
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      scripting: {
        getRegisteredContentScripts: async ({ ids }) => registered.filter((id) => ids.includes(id)).map((id) => ({ id })),
        unregisterContentScripts: async ({ ids }) => {
          if (unregisterFails) throw new Error("Unable to unregister");
          calls.unregistered.push(...ids);
        },
      },
      runtime: {
        onMessage: { addListener: noop },
        onInstalled: { addListener: (listener) => { onInstalled = listener; } },
        onStartup: { addListener: noop },
        getManifest: () => ({ version: "2.1" }),
        getURL: (path) => `chrome-extension://lingon/${path}`,
      },
      action: { setBadgeText: noop, setBadgeBackgroundColor: noop },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        session: { set: async () => {} },
        local: {
          get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, storage[key]])),
          set: async (values) => { Object.assign(storage, values); },
          remove: async (keys) => { for (const key of [keys].flat()) delete storage[key]; },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  return { calls, storage, onInstalled };
}

const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe("YouTube is a required permission", () => {
  // The owner accepted that Chrome turns Lingon off for existing users until
  // they accept the bigger warning (docs/decisions.md, 2026-12-19).
  test("the manifest loads the YouTube scripts like the other sites", () => {
    expect(manifest.host_permissions).toContain(YOUTUBE);
    expect(manifest.optional_host_permissions).toBeUndefined();
    const youtube = manifest.content_scripts.filter((entry) => entry.matches.includes(YOUTUBE));
    expect(youtube).toEqual([
      { matches: [YOUTUBE], js: ["youtube-bridge.js"], run_at: "document_start", world: "MAIN" },
      { matches: [YOUTUBE], js: ["watch-tracker.js", "content.js"], css: ["content.css"], run_at: "document_end" },
    ]);
  });

  test("the files the YouTube scripts need ship in the build", () => {
    const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
    const youtube = manifest.content_scripts.filter((entry) => entry.matches.includes(YOUTUBE));
    for (const file of youtube.flatMap((entry) => [...entry.js, ...(entry.css ?? [])])) {
      expect(existsSync(new URL(`./${file}`, import.meta.url))).toBe(true);
      expect(vite).toContain(file);
    }
  });

  test("an update removes the scripts 2.0 registered at runtime, so nothing runs twice", async () => {
    const { calls, storage, onInstalled } = fixture({ registered: ["youtube-bridge", "youtube-overlay"] });
    onInstalled({ reason: "update", previousVersion: "2.0.6" });
    await settle();
    expect(calls.unregistered).toEqual(["youtube-bridge", "youtube-overlay"]);
    expect(storage.youtubeAccessDeclined).toBeUndefined();
  });

  test("an install with nothing registered unregisters nothing", async () => {
    const { calls, onInstalled } = fixture();
    onInstalled({ reason: "install" });
    await settle();
    expect(calls.unregistered).toEqual([]);
  });

  test("a failed cleanup does not stop the rest of the update", async () => {
    const { storage, onInstalled } = fixture({ registered: ["youtube-bridge"], unregisterFails: true });
    expect(() => onInstalled({ reason: "update", previousVersion: "2.0.6" })).not.toThrow();
    await settle();
    expect(storage.showChangelog).toBe(true);
  });

  test("Lingon no longer asks Chrome for YouTube access", () => {
    expect(backgroundSource).not.toContain("addHostAccessRequest");
    expect(existsSync(new URL("./data/youtube-access.ts", import.meta.url))).toBe(false);
  });
});
