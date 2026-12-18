import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const contentSource = readFileSync(new URL("./content.js", import.meta.url), "utf8");
const noop = () => {};
const quietConsole = { log: noop, warn: noop, error: noop };
const settle = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

// UR Play's player leaves its <video> empty until play is pressed, so the
// metadata can arrive long after Lingon first looks at the player.
function fixture({ subtitlesEnabled = true } = {}) {
  const href = "https://urplay.se/program/244366-nyhetskoll-veckan-arskronika-2026";
  const location = { href, hostname: "urplay.se" };
  const storage = { subtitlesEnabled };
  const messages = [];
  const listeners = new Map();
  const video = {
    readyState: 0, duration: NaN, paused: true, currentTime: 0, isConnected: true,
    parentElement: {}, closest: () => null,
    getBoundingClientRect: () => ({ width: 800, height: 450 }),
    getClientRects: () => [{}],
    addEventListener(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
    },
    removeEventListener(name, handler) {
      listeners.set(name, (listeners.get(name) || []).filter((entry) => entry !== handler));
    },
    dispatch(name) {
      for (const handler of listeners.get(name) || []) handler({ target: video });
    },
  };
  const context = createContext({
    console: quietConsole, URL, location, crypto,
    // The 5 s wait for metadata runs out at once.
    setTimeout: (callback) => { queueMicrotask(callback); return 0; },
    clearTimeout: noop, setInterval: noop,
    PerformanceObserver: class { observe() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    Node: { ELEMENT_NODE: 1 },
    document: {
      body: {}, querySelector: () => null, querySelectorAll: (selector) => (selector === "video" ? [video] : []),
      getElementById: () => null, addEventListener: noop,
    },
    window: { location, innerWidth: 1280, addEventListener: noop },
    chrome: {
      storage: {
        local: {
          get: (keys, callback) => {
            const values = Object.fromEntries(keys.map((key) => [key, storage[key]]));
            if (callback) callback(values);
            return Promise.resolve(values);
          },
          set: (values) => Object.assign(storage, values),
        },
        onChanged: { addListener: noop },
      },
      runtime: {
        onMessage: { addListener: noop },
        sendMessage: (message, callback) => {
          messages.push(message);
          callback?.({ subtitleOptions: [] });
        },
      },
    },
  });
  // Each look at the clock is a second later, so the wait for metadata ends.
  runInContext("Date.now = () => (globalThis.__clock = (globalThis.__clock || 0) + 1000)", context);
  // Loading the script starts the first attempt, as on a real page.
  runInContext(contentSource, context);
  return { context, video, storage, messages };
}

const videoFound = (messages) => messages.filter((message) => message.action === "videoFound");

describe("a player that loads its video only when play is pressed", () => {
  test("subtitles start once the video loads, even after the first wait ran out", async () => {
    const { video, messages } = fixture();
    await settle();
    expect(videoFound(messages)).toHaveLength(0);

    Object.assign(video, { readyState: 1, duration: 1848 });
    video.dispatch("loadedmetadata");
    await settle();

    expect(videoFound(messages)).toEqual([{ action: "videoFound", videoId: "urplay:244366" }]);
  });

  test("waiting again does not start subtitles twice", async () => {
    const { context, video, messages } = fixture();
    await settle();
    expect(await runInContext("initializeSubtitleSystem()", context)).toBe(false);

    Object.assign(video, { readyState: 1, duration: 1848 });
    video.dispatch("loadedmetadata");
    await settle();

    expect(videoFound(messages)).toHaveLength(1);
  });

  // The popup's on/off switch and track picker start their own attempt; when
  // that one is still waiting as the video loads, it alone sets up subtitles.
  test("an attempt started meanwhile takes over, so there is one overlay", async () => {
    const { context, video, messages } = fixture();
    await settle();

    runInContext("Date.now = () => 0", context);
    const attempt = runInContext("initializeSubtitleSystem()", context);
    Object.assign(video, { readyState: 1, duration: 1848 });
    video.dispatch("loadedmetadata");
    await attempt;
    await settle();

    expect(videoFound(messages)).toHaveLength(1);
  });

  test("nothing starts if subtitles were turned off meanwhile", async () => {
    const { video, storage, messages } = fixture();
    await settle();

    storage.subtitlesEnabled = false;
    Object.assign(video, { readyState: 1, duration: 1848 });
    video.dispatch("loadedmetadata");
    await settle();

    expect(videoFound(messages)).toHaveLength(0);
  });
});
