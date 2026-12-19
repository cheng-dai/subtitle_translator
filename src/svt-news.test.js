import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { getAnalyticsSnapshot, recordWatchProgress } from "./analytics-store.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const ARTICLE = "https://www.svt.se/nyheter/lokalt/vasterbotten/per-37-dog-fick-ingen-vardhjalp-trots-upprepade-larm";
const noop = () => {};

// Loads the detector the way Chrome does: once per page, before content.js,
// with the page's PerformanceObserver. `play(url, startTime)` is the player
// requesting a video.
function detectorFixture(href = ARTICLE) {
  const url = new URL(href);
  const location = { href, hostname: url.hostname, origin: url.origin, pathname: url.pathname, search: url.search };
  let deliver = null;
  const context = createContext({
    location, URL,
    PerformanceObserver: class {
      constructor(callback) { deliver = (entries) => callback({ getEntries: () => entries }); }
      observe(options) { this.options = options; context.observed = options; }
    },
  });
  runInContext(read("./svt-video-detector.js"), context);
  const play = (name, startTime = 1) => deliver?.([{ name, startTime }]);
  const navigate = (next) => {
    const nextUrl = new URL(next);
    Object.assign(location, { href: next, hostname: nextUrl.hostname, origin: nextUrl.origin, pathname: nextUrl.pathname, search: nextUrl.search });
  };
  const videoId = () => runInContext("lingonSvtVideo.videoIdForPage(location.href)", context);
  return { context, play, navigate, videoId };
}

describe("finding the video on an svt.se page", () => {
  test("there is no video until the player asks for one", () => {
    const { videoId } = detectorFixture();
    expect(videoId()).toBeNull();
  });

  test("the player's request names the video", () => {
    const { play, videoId } = detectorFixture();
    play("https://video.svt.se/video/KQrEzw5");
    expect(videoId()).toBe("svt:KQrEzw5");
  });

  test("starting a second video switches to it", () => {
    const { play, videoId } = detectorFixture();
    play("https://video.svt.se/video/KQrEzw5", 10);
    play("https://video.svt.se/video/jXb9Qe2?format=x", 50);
    expect(videoId()).toBe("svt:jXb9Qe2");
  });

  test("requests reported out of order still pick the latest", () => {
    const { play, videoId } = detectorFixture();
    play("https://video.svt.se/video/later01", 50);
    play("https://video.svt.se/video/earlier1", 10);
    expect(videoId()).toBe("svt:later01");
  });

  test("other requests are ignored", () => {
    const { play, videoId } = detectorFixture();
    for (const name of [
      "https://api.svt.se/ditto/api/v3/manifest?manifestUrl=https://video.svt.se/video/KQrEzw5",
      "https://www.svt.se/video/KQrEzw5",
      "https://video.svt.se/videos/KQrEzw5",
      "https://svt-vod-1n.akamaized.net/d0/world/text-open.vtt",
    ]) play(name);
    expect(videoId()).toBeNull();
  });

  test("moving to another article forgets the last article's video", () => {
    const { play, navigate, videoId } = detectorFixture();
    play("https://video.svt.se/video/KQrEzw5");
    navigate("https://www.svt.se/nyheter/inrikes/another-article");
    expect(videoId()).toBeNull();
    play("https://video.svt.se/video/newone1", 99);
    expect(videoId()).toBe("svt:newone1");
  });

  test("keeps seeing requests made before it started and after the browser's list is full", () => {
    const { context } = detectorFixture();
    expect(context.observed).toEqual({ type: "resource", buffered: true });
  });

  test("does nothing outside svt.se", () => {
    const { context, videoId } = detectorFixture("https://www.svtplay.se/video/abc123/program");
    expect(context.observed).toBeUndefined();
    expect(videoId()).toBeNull();
  });
});

describe("Lingon on svt.se", () => {
  const manifest = JSON.parse(read("./manifest.json"));

  test("asks for svt.se, which also covers SVT's video service", () => {
    expect(manifest.host_permissions).toContain("https://*.svt.se/*");
    expect(manifest.host_permissions).not.toContain("https://video.svt.se/*");
  });

  test("runs its page scripts there, the detector first", () => {
    const entry = manifest.content_scripts.find((script) => script.js.includes("content.js") && !script.matches.includes("https://www.youtube.com/*"));
    expect(entry.matches).toContain("https://*.svt.se/*");
    expect(entry.js[0]).toBe("svt-video-detector.js");
    expect(read("../vite.config.ts")).toContain('copyFileSync("src/svt-video-detector.js", "dist/svt-video-detector.js")');
    expect(existsSync(new URL("./svt-video-detector.js", import.meta.url))).toBe(true);
  });

  test("the page script reads the video from the detector and counts svt.se as SVT", () => {
    const url = new URL(ARTICLE);
    const location = { href: ARTICLE, hostname: url.hostname };
    const context = createContext({
      console: { log: noop, warn: noop, error: noop }, URL, location, crypto,
      setTimeout: () => 0, clearTimeout: noop, setInterval: noop,
      PerformanceObserver: class { observe() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      Node: { ELEMENT_NODE: 1 },
      document: { body: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop },
      window: { location, innerWidth: 1280, addEventListener: noop },
      lingonSvtVideo: { videoIdForPage: (href) => (href === ARTICLE ? context.playing : null) },
      chrome: {
        storage: { local: { get: (keys, callback) => { callback?.({}); return Promise.resolve({}); }, set: noop }, onChanged: { addListener: noop } },
        runtime: { onMessage: { addListener: noop }, sendMessage: (message, callback) => callback?.({}) },
      },
    });
    context.playing = null;
    runInContext(read("./content.js").replace(/^import .*;\n/gm, ""), context);
    expect(runInContext("getVideoIdFromUrl(location.href)", context)).toBeNull();
    context.playing = "svt:KQrEzw5";
    expect(runInContext("getVideoIdFromUrl(location.href)", context)).toBe("svt:KQrEzw5");
    expect(runInContext("detectVideoPage()", context)).toBe(true);
    expect(runInContext("getSiteKey()", context)).toBe("svt");
  });

  // A tall, narrow news clip as shown on 2026-12-19: 379 × 673 px in a 1280 px window.
  function contentContext(href = ARTICLE) {
    const url = new URL(href);
    const location = { href, hostname: url.hostname };
    const documentElement = { dataset: {} };
    const context = createContext({
      console: { log: noop, warn: noop, error: noop }, URL, location, crypto,
      setTimeout: () => 0, clearTimeout: noop, setInterval: noop,
      PerformanceObserver: class { observe() {} },
      MutationObserver: class { observe() {} disconnect() {} },
      Node: { ELEMENT_NODE: 1 },
      document: { documentElement, body: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop },
      window: { location, innerWidth: 1280, addEventListener: noop },
      lingonSvtVideo: { videoIdForPage: () => null },
      chrome: {
        storage: { local: { get: (keys, callback) => { callback?.({}); return Promise.resolve({}); }, set: noop }, onChanged: { addListener: noop } },
        runtime: { onMessage: { addListener: noop }, sendMessage: (message, callback) => callback?.({}) },
      },
    });
    runInContext(read("./content.js").replace(/^import .*;\n/gm, ""), context);
    return { context, documentElement };
  }

  test("hides SVT's own captions on svt.se while Lingon shows subtitles", () => {
    const { context, documentElement } = contentContext();
    runInContext("setNativeCaptionsHidden(true)", context);
    expect(documentElement.dataset.lingonCaptions).toBe("active");
    runInContext("setNativeCaptionsHidden(false)", context);
    expect(documentElement.dataset.lingonCaptions).toBeUndefined();
    expect(read("./content.css")).toContain('html[data-lingon-captions="active"] [data-rt="subtitles-container"]');
  });

  test("leaves SVT Play's captions to the viewer, as before", () => {
    const { context, documentElement } = contentContext("https://www.svtplay.se/video/abc123/program");
    runInContext("setNativeCaptionsHidden(true)", context);
    expect(documentElement.dataset.lingonCaptions).toBeUndefined();
  });

  test("a narrow player gets smaller text that may use nearly its whole width", () => {
    const { context } = contentContext();
    const narrow = runInContext("getResponsiveSubtitleStyles(1, 379)", context);
    expect(narrow.fontSize).toBeLessThanOrEqual(16);
    expect(narrow.fontSize).toBeGreaterThanOrEqual(14);
    expect(narrow.maxWidth).toBe("92%");
    expect(runInContext("getResponsiveSubtitleStyles(2, 379)", context).fontSize).toBeCloseTo(narrow.fontSize * 2, 5);
  });

  test("wide players and fullscreen keep today's sizes", () => {
    const { context } = contentContext();
    expect(runInContext("getResponsiveSubtitleStyles(1, 1200)", context)).toEqual({ fontSize: 24, maxWidth: "60%" });
    expect(runInContext("getResponsiveSubtitleStyles(1, 0)", context)).toEqual({ fontSize: 24, maxWidth: "60%" });
  });

  test("watch history uses the detector too", () => {
    expect(read("./watch-tracker.js")).toContain("lingonSvtVideo.videoIdForPage(location.href)");
  });

  test("watch history keeps the article's link", async () => {
    const store = {};
    const storage = {
      get: async (keys) => (keys == null ? { ...store } : Object.fromEntries([keys].flat().filter((key) => key in store).map((key) => [key, store[key]]))),
      set: async (values) => { Object.assign(store, values); },
    };
    await recordWatchProgress(storage, {
      sessionId: "s1", videoId: "svt:KQrEzw5", provider: "svt", title: "Per, 37, fick ingen vård", url: ARTICLE,
      durationSeconds: 133, positionSeconds: 30, sessionWatchedSeconds: 30, recordedAt: Date.now(),
    });
    const snapshot = await getAnalyticsSnapshot(storage);
    expect(JSON.stringify(snapshot)).toContain(ARTICLE);
  });

  test("the popup treats svt.se as a supported site", () => {
    const popup = read("./popup.tsx");
    expect(popup).toContain("/^https:\\/\\/(([^/]+\\.)?(svtplay|urplay|svt)\\.se|www\\.youtube\\.com)\\//");
    expect(popup).toContain("/svtplay\\.se|svt\\.se|urplay\\.se|youtube\\.com/");
  });
});
