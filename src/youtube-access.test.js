import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const manifest = JSON.parse(readFileSync(new URL("./manifest.json", import.meta.url), "utf8"));
const noop = () => {};
const YOUTUBE = "https://www.youtube.com/*";

function fixture({ granted = false, registered = [], activeTab = null } = {}) {
  const calls = { registered: [], unregistered: [], reloaded: [] };
  let onAdded;
  let onRemoved;
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, URLSearchParams,
    chrome: {
      permissions: {
        contains: async ({ origins }) => granted && origins.includes(YOUTUBE),
        onAdded: { addListener: (listener) => { onAdded = listener; } },
        onRemoved: { addListener: (listener) => { onRemoved = listener; } },
      },
      scripting: {
        getRegisteredContentScripts: async ({ ids }) => registered.filter((id) => ids.includes(id)).map((id) => ({ id })),
        registerContentScripts: async (scripts) => { calls.registered.push(...scripts); },
        unregisterContentScripts: async ({ ids }) => { calls.unregistered.push(...ids); },
      },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: {
        onRemoved: { addListener: noop }, onUpdated: { addListener: noop },
        query: async () => (activeTab ? [activeTab] : []),
        reload: async (id) => { calls.reloaded.push(id); },
      },
      storage: { session: { set: async () => {} } },
    },
  });
  runInContext(backgroundSource, context);
  const sync = () => runInContext("syncYouTubeAccess()", context);
  return { calls, sync, onAdded, onRemoved, setGranted: (value) => { granted = value; } };
}

describe("YouTube is opt-in", () => {
  // Growing the install warning would make Chrome turn Lingon off for every
  // existing user until they accepted it (docs/decisions.md).
  test("the manifest asks for YouTube only as an optional permission", () => {
    const staticMatches = manifest.content_scripts.flatMap((entry) => entry.matches);
    expect(staticMatches.some((match) => match.includes("youtube"))).toBe(false);
    expect(manifest.host_permissions.some((origin) => origin.includes("youtube"))).toBe(false);
    expect(manifest.optional_host_permissions).toEqual([YOUTUBE]);
    expect(manifest.permissions).toEqual(["storage", "activeTab", "scripting"]);
  });

  test("YouTube scripts load once access is granted, and the files they need ship", async () => {
    const { calls, sync } = fixture({ granted: true });
    expect(await sync()).toBe(true);
    expect(calls.registered.map((script) => script.id)).toEqual(["youtube-bridge", "youtube-overlay"]);
    expect(calls.registered[0].world).toBe("MAIN");
    expect(calls.registered[0].runAt).toBe("document_start");
    const vite = readFileSync(new URL("../vite.config.ts", import.meta.url), "utf8");
    for (const file of calls.registered.flatMap((script) => [...script.js, ...(script.css ?? [])])) {
      expect(existsSync(new URL(`./${file}`, import.meta.url))).toBe(true);
      expect(vite).toContain(file);
    }
  });

  test("without access nothing runs on YouTube, and removing access unloads it", async () => {
    const none = fixture();
    expect(await none.sync()).toBe(false);
    expect(none.calls.registered).toEqual([]);

    const removed = fixture({ registered: ["youtube-bridge", "youtube-overlay"] });
    removed.onRemoved({ origins: [YOUTUBE] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(removed.calls.unregistered).toEqual(["youtube-bridge", "youtube-overlay"]);
    expect(removed.calls.registered).toEqual([]);
  });

  test("granting access reloads the YouTube tab it was granted from", async () => {
    const onYouTube = fixture({ granted: true, activeTab: { id: 4, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
    onYouTube.onAdded({ origins: [YOUTUBE] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onYouTube.calls.registered.length).toBe(2);
    expect(onYouTube.calls.reloaded).toEqual([4]);

    const fromSettings = fixture({ granted: true, activeTab: { id: 5, url: "chrome-extension://lingon/settings.html" } });
    fromSettings.onAdded({ origins: [YOUTUBE] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fromSettings.calls.reloaded).toEqual([]);

    const other = fixture({ granted: true, activeTab: { id: 6, url: "https://www.youtube.com/" } });
    other.onAdded({ origins: ["https://example.com/*"] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(other.calls.registered).toEqual([]);
  });
});
