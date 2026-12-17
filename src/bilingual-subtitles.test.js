import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const contentSource = readFileSync(new URL("./content.js", import.meta.url), "utf8");
const noop = () => {};
const quietConsole = { log: noop, warn: noop, error: noop };

function backgroundFixture(translate = async () => "Hello") {
  const context = createContext({
    console: quietConsole,
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: { session: { set: async () => {} } },
    },
  });
  runInContext(backgroundSource, context);
  const state = {
    videoId: "svt:example", subtitleUrl: "track.vtt", targetLanguage: "en",
    subtitles: [{ startTime: 1, endTime: 3, text: "Hej" }],
    cache: {}, translator: { translate },
  };
  context.testState = state;
  runInContext("tabState.set(1, testState)", context);
  return { context, state };
}

describe("AI explanation access and context", () => {
  function fixture(age = 0) {
    const { context, state } = backgroundFixture();
    context.AbortSignal = AbortSignal;
    context.chrome.storage.local = {
      get: async () => ({ trialStartedAt: Date.now() - age, licenseInstallationId: "installation-12345678", licenseKey: "existing-lifetime-license" }),
    };
    return { context, state };
  }
  test("expired trials reject AI even with a lifetime license", async () => {
    const { context } = fixture(7 * 86400000);
    const result = await runInContext("explainSubtitle(1, {})", context);
    expect(result.error).toContain("trial has ended");
  });
  test("validates the cue and selection and caches repeated explanations", async () => {
    const { context } = fixture();
    const cue = await runInContext("getCueForTime(1, 2)", context);
    const requests = [];
    context.fetch = async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ explanation: "Hej means hello." }) };
    };
    context.request = { time: 2, cueId: cue.cueId, videoId: cue.videoId, selectedText: "Hej" };
    expect(await runInContext("explainSubtitle(1, request)", context)).toEqual({ explanation: "Hej means hello." });
    await runInContext("explainSubtitle(1, request)", context);
    expect(requests).toHaveLength(1);
    expect(requests[0].originalText).toBe("Hej");
    expect(requests[0].licenseKey).toBeUndefined();
    context.request.selectedText = "something else";
    expect((await runInContext("explainSubtitle(1, request)", context)).error).toContain("Select a word");
    context.request.videoId = "svt:other";
    expect((await runInContext("explainSubtitle(1, request)", context)).error).toContain("changed");
    expect(requests).toHaveLength(1);
  });
  test("provider failures are retryable and never cached", async () => {
    const { context } = fixture();
    const cue = await runInContext("getCueForTime(1, 2)", context);
    context.request = { time: 2, cueId: cue.cueId, videoId: cue.videoId };
    context.fetch = async () => { throw new Error("Network failure"); };
    expect((await runInContext("explainSubtitle(1, request)", context)).error).toContain("connection");
    context.fetch = async () => ({ ok: true, json: async () => ({ explanation: "Hello." }) });
    expect((await runInContext("explainSubtitle(1, request)", context)).explanation).toBe("Hello.");
  });
});

describe("bilingual cue responses", () => {
  test("includes adjacent subtitle positions with safe track boundaries", async () => {
    const { context, state } = backgroundFixture();
    state.subtitles = [
      { startTime: 0, endTime: 2, text: "One" },
      { startTime: 4, endTime: 6, text: "Two" },
      { startTime: 8, endTime: 10, text: "Three" },
    ];
    const first = await runInContext("getCueForTime(1, 1)", context);
    expect(first.previousStartTime).toBeNull();
    expect(first.nextStartTime).toBe(4);
    const middle = await runInContext("getCueForTime(1, 5)", context);
    expect(middle.previousStartTime).toBe(0);
    expect(middle.nextStartTime).toBe(8);
    const last = await runInContext("getSubtitleForTime(1, 9)", context);
    expect(last.previousStartTime).toBe(4);
    expect(last.nextStartTime).toBeNull();
  });
  test("preserves line breaks in the Swedish source", () => {
    const { context } = backgroundFixture();
    context.vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n–Hej!\n–Vad kul.\n";
    expect(runInContext("parseWebVTT(vtt)[0].text", context)).toBe("–Hej!\n–Vad kul.");
  });

  test("source is available before translation and both responses share the same cue", async () => {
    let calls = 0;
    const { context } = backgroundFixture(async () => { calls++; return "Hello"; });
    const source = await runInContext("getCueForTime(1, 2)", context);
    expect(source.originalText).toBe("Hej");
    expect(source.translatedText).toBe("");
    expect(calls).toBe(0);
    const pair = await runInContext("getSubtitleForTime(1, 2)", context);
    expect(pair.cueId).toBe(source.cueId);
    expect(pair.originalText).toBe("Hej");
    expect(pair.translatedText).toBe("Hello");
    const cached = await runInContext("getCueForTime(1, 2)", context);
    expect(cached.translatedText).toBe("Hello");
  });

  test("does not show the next cue early or retain an expired cue", async () => {
    const { context } = backgroundFixture();
    expect(await runInContext("getCueForTime(1, 0.8)", context)).toBeNull();
    expect(await runInContext("getCueForTime(1, 3)", context)).toBeNull();
  });

  test("translation failure retains Swedish without duplicating it below", async () => {
    const { context } = backgroundFixture(async () => { throw new Error("Unavailable"); });
    const pair = await runInContext("getSubtitleForTime(1, 2)", context);
    expect(pair.originalText).toBe("Hej");
    expect(pair.translatedText).toBe("");
  });

  test("discard a translation that finishes after a language change", async () => {
    let finish;
    const { context, state } = backgroundFixture(() => new Promise((resolve) => { finish = resolve; }));
    const pending = runInContext("getSubtitleForTime(1, 2)", context);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    state.targetLanguage = "de";
    finish("Hello");
    expect(await pending).toBeNull();
    expect(Object.keys(state.cache)).toHaveLength(0);
  });
});

function contentFixture(settings = {}) {
  const original = { textContent: "" };
  const translated = { textContent: "", dataset: {} };
  const rect = { top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 };
  const container = {
    style: {}, dataset: {}, isConnected: true,
    getBoundingClientRect: () => rect,
    querySelector: (selector) => selector.includes("original") ? original
      : selector.includes("translated-subtitle-text") ? translated
        : selector.includes("update-notice") ? null : {},
  };
  const video = { currentTime: 2, getBoundingClientRect: () => rect };
  const location = { href: "https://www.svtplay.se/" };
  const pending = [];
  const context = createContext({
    console: quietConsole, URL, location, crypto,
    setTimeout: noop, clearTimeout: noop, setInterval: noop,
    PerformanceObserver: class { observe() {} },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: noop },
    window: { location, innerWidth: 1280, addEventListener: noop },
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      storage: { local: { get: (keys, callback) => callback?.(settings) }, onChanged: { addListener: (callback) => { context.storageChanged = callback; } } },
      runtime: { onMessage: { addListener: noop }, sendMessage: (message, respond) => pending.push({ message, respond }) },
    },
    testVideo: video, testContainer: container,
  });
  runInContext(contentSource, context);
  location.href = "https://www.svtplay.se/video/example";
  runInContext("currentVideo = testVideo; currentSubtitleContainer = testContainer", context);
  return { context, original, translated, video, pending, container };
}

describe("subtitle layout preference", () => {
  test("defaults to stacked and restores a saved side-by-side preference", () => {
    const defaults = contentFixture();
    runInContext("applySubtitleLayout(testVideo, testContainer)", defaults.context);
    expect(defaults.container.dataset.subtitleLayout).toBe("stacked");
    const saved = contentFixture({ subtitleLayout: "side-by-side" });
    runInContext("applySubtitleLayout(testVideo, testContainer)", saved.context);
    expect(saved.container.dataset.subtitleLayout).toBe("side-by-side");
    expect(saved.container.style.width).toBe("688px");
  });

  test("falls back for narrow players and large text, then restores columns", () => {
    const { context, container, video } = contentFixture({ subtitleLayout: "side-by-side" });
    video.getBoundingClientRect = () => ({ width: 600 });
    runInContext("applySubtitleLayout(testVideo, testContainer)", context);
    expect(container.dataset.subtitleLayout).toBe("stacked");
    expect(container.style.width).toBe("516px");
    video.getBoundingClientRect = () => ({ width: 1200 });
    runInContext("applySubtitleLayout(testVideo, testContainer)", context);
    expect(container.dataset.subtitleLayout).toBe("side-by-side");
    runInContext("fontScale = 2; applySubtitleLayout(testVideo, testContainer)", context);
    expect(container.dataset.subtitleLayout).toBe("stacked");
    runInContext("fontScale = 1; applySubtitleLayout(testVideo, testContainer)", context);
    expect(container.dataset.subtitleLayout).toBe("side-by-side");
  });

  test("local preference changes update an open player and removal resets the layout", () => {
    const { context, container, video } = contentFixture();
    context.document.getElementById = () => container;
    context.document.querySelectorAll = () => [video];
    video.getClientRects = () => [video.getBoundingClientRect()];
    context.storageChanged({ subtitleLayout: { newValue: "side-by-side" } }, "sync");
    expect(runInContext("subtitleLayout", context)).toBe("stacked");
    context.storageChanged({ subtitleLayout: { newValue: "side-by-side" } }, "local");
    expect(container.dataset.subtitleLayout).toBe("side-by-side");
    context.storageChanged({ subtitleLayout: {} }, "local");
    expect(container.dataset.subtitleLayout).toBe("stacked");
    // Stacked keeps a fixed width so controls don't move as subtitles change.
    expect(container.style.width).toBe(container.style.maxWidth);
    expect(container.style.width).not.toBe("");
  });
});

const cue = {
  videoId: "svt:example", cueId: "cue1", originalText: "Hej",
  translatedText: "", startTime: 1, endTime: 3, targetLanguage: "en",
};
async function settle() { for (let i = 0; i < 20; i++) await Promise.resolve(); }

// Minimal DOM fixture for exercising construction and interaction of the real controls.
function subtitleElement(tagName = "div") {
  const listeners = new Map();
  const element = {
    tagName, dataset: {}, children: [], attributes: {}, style: {},
    appendChild(child) { this.children.push(child); },
    replaceChildren() { this.children = []; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
    },
    async dispatch(name, properties = {}) {
      const event = { target: this, stopPropagation: noop, preventDefault: noop, ...properties };
      for (const handler of listeners.get(name) || []) await handler(event);
    },
    closest() { return this.tagName === "button" ? this : null; },
    querySelector(selector) {
      const key = selector.slice(6, -1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      for (const child of this.children) {
        if (child.dataset[key]) return child;
        const nested = child.querySelector(selector);
        if (nested) return nested;
      }
      return null;
    },
  };
  return element;
}

describe("compact replay controls", () => {
  function controlsFixture() {
    const { context } = contentFixture();
    const container = subtitleElement();
    context.document.createElement = subtitleElement;
    context.testContainer = container;
    context.testCue = cue;
    runInContext("setBilingualSubtitleText(testContainer, testCue)", context);
    return { context, container };
  }

  test("creates accessible normal and slow replay buttons and routes their actions", async () => {
    const { context, container } = controlsFixture();
    const pair = container.querySelector("[data-subtitle-text-pair]");
    expect(pair.children[0].dataset.subtitleLine).toBe("original");
    expect(pair.children[0].children[0].dataset.originalSubtitleText).toBe("true");
    expect(pair.children[1].dataset.subtitleLine).toBe("translation");
    expect(pair.children[1].children[0].dataset.translatedSubtitleText).toBe("true");
    expect(pair.querySelector("[data-subtitle-controls]")).toBeNull();
    const normal = container.querySelector("[data-subtitle-replay]");
    const slow = container.querySelector("[data-subtitle-slow-replay]");
    expect(normal.textContent).toBe("↺");
    expect(slow.textContent).toBe("↺ 0.75×");
    expect(normal.title).toBe("Replay current subtitle");
    expect(slow.title).toContain("0.75×");
    expect(slow.attributes["aria-label"]).toContain("slowly");
    expect(normal.disabled).toBe(false);
    expect(slow.disabled).toBe(false);
    const calls = [];
    context.testReplay = async (target, isSlow) => { calls.push({ target, isSlow }); return true; };
    runInContext("replayCurrentSubtitle = testReplay", context);
    await normal.dispatch("click");
    await slow.dispatch("click");
    expect(calls.map((call) => call.isSlow)).toEqual([false, true]);
    expect(calls.every((call) => call.target === container)).toBe(true);
    let stopped = false;
    await slow.dispatch("mousedown", { stopPropagation: () => { stopped = true; } });
    expect(stopped).toBe(true);
    runInContext('setTranslatedSubtitleText(testContainer, "")', context);
    expect(normal.disabled).toBe(true);
    expect(slow.disabled).toBe(true);
  });

  test("touch taps toggle controls, movement does not, and clearing a cue hides them", async () => {
    const { context, container } = controlsFixture();
    const touch = { pointerType: "touch", clientX: 20, clientY: 20 };
    await container.dispatch("pointerdown", touch);
    await container.dispatch("pointerup", touch);
    expect(container.dataset.controlsVisible).toBe("true");
    await container.dispatch("pointerdown", touch);
    await container.dispatch("pointerup", touch);
    expect(container.dataset.controlsVisible).toBe("false");
    await container.dispatch("pointerdown", touch);
    await container.dispatch("pointerup", { ...touch, clientY: 40 });
    expect(container.dataset.controlsVisible).toBe("false");
    await container.dispatch("pointerdown", touch);
    await container.dispatch("pointerup", touch);
    runInContext('setTranslatedSubtitleText(testContainer, "")', context);
    expect(container.dataset.controlsVisible).toBe("false");
  });

  test("navigation controls are labelled, disable boundaries, and route clicks", async () => {
    const { context, container } = controlsFixture();
    const previous = container.querySelector("[data-subtitle-previous]");
    const next = container.querySelector("[data-subtitle-next]");
    expect(previous.attributes["aria-label"]).toBe("Previous subtitle");
    expect(next.attributes["aria-label"]).toBe("Next subtitle");
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(true);
    context.testCue = { ...cue, previousStartTime: 0, nextStartTime: 4 };
    runInContext("setBilingualSubtitleText(testContainer, testCue)", context);
    expect(previous.disabled).toBe(false);
    expect(next.disabled).toBe(false);
    const directions = [];
    context.testNavigate = async (target, direction) => { directions.push(direction); return true; };
    runInContext("navigateSubtitle = testNavigate", context);
    await previous.dispatch("click");
    await next.dispatch("click");
    expect(directions).toEqual(["previous", "next"]);
    let stopped = false;
    await previous.dispatch("mousedown", { stopPropagation: () => { stopped = true; } });
    expect(stopped).toBe(true);
    runInContext('setTranslatedSubtitleText(testContainer, "")', context);
    expect(previous.disabled).toBe(true);
    expect(next.disabled).toBe(true);
  });

  test("successful replay stays quiet without changing button labels", async () => {
    const { context, container } = controlsFixture();
    const timers = [];
    context.setTimeout = (callback) => { timers.push(callback); return timers.length; };
    runInContext("replayCurrentSubtitle = async () => true", context);
    const normal = container.querySelector("[data-subtitle-replay]");
    const slow = container.querySelector("[data-subtitle-slow-replay]");
    const status = container.querySelector("[data-subtitle-replay-status]");
    expect(status.attributes.role).toBe("status");
    await normal.dispatch("click");
    expect(status.textContent).toBe("");
    await slow.dispatch("click");
    expect(status.textContent).toBe("");
    expect(normal.textContent).toBe("↺");
    expect(slow.textContent).toBe("↺ 0.75×");
    expect(timers).toHaveLength(0);
  });

  test("shows a failed replay and clears feedback when the cue clears", async () => {
    const { context, container } = controlsFixture();
    runInContext("replayCurrentSubtitle = async () => false", context);
    await container.querySelector("[data-subtitle-replay]").dispatch("click");
    const status = container.querySelector("[data-subtitle-replay-status]");
    expect(status.textContent).toBe("Replay unavailable");
    runInContext('setTranslatedSubtitleText(testContainer, "")', context);
    expect(status.textContent).toBe("");
  });

  test("late replay results cannot overwrite a newer action or a cleared cue", async () => {
    const { context, container } = controlsFixture();
    let resolveReplay;
    context.testReplay = () => new Promise((resolve) => { resolveReplay = resolve; });
    runInContext("replayCurrentSubtitle = testReplay", context);
    const normal = container.querySelector("[data-subtitle-replay]");
    const status = container.querySelector("[data-subtitle-replay-status]");
    const first = normal.dispatch("click");
    runInContext("replayCurrentSubtitle = async () => true", context);
    await container.querySelector("[data-subtitle-slow-replay]").dispatch("click");
    resolveReplay(false);
    await first;
    expect(status.textContent).toBe("");
    runInContext("replayCurrentSubtitle = testReplay", context);
    const pending = normal.dispatch("click");
    runInContext('setTranslatedSubtitleText(testContainer, "")', context);
    resolveReplay(true);
    await pending;
    expect(status.textContent).toBe("");
  });
});

describe("bilingual rendering", () => {
  test("renders Swedish immediately and adds its translation when ready", async () => {
    const { context, original, translated, pending } = contentFixture();
    runInContext("handleTimeUpdate(testVideo, testContainer)", context);
    pending.shift().respond(cue);
    await settle();
    expect(original.textContent).toBe("Hej");
    expect(translated.textContent).toBe("");
    pending.shift().respond({ ...cue, translatedText: "Hello" });
    await settle();
    expect(original.textContent).toBe("Hej");
    expect(translated.textContent).toBe("Hello");
  });

  test("a seek prevents a late translation from overwriting the new cue", async () => {
    const { context, original, translated, video, pending } = contentFixture();
    runInContext("handleTimeUpdate(testVideo, testContainer)", context);
    pending.shift().respond(cue);
    await settle();
    const lateTranslation = pending.shift();
    video.currentTime = 8;
    runInContext("handleTimeUpdate(testVideo, testContainer)", context);
    pending.shift().respond({ ...cue, cueId: "cue2", startTime: 7, endTime: 9,
      originalText: "Tack", translatedText: "Thanks" });
    await settle();
    lateTranslation.respond({ ...cue, translatedText: "Hello" });
    await settle();
    expect(original.textContent).toBe("Tack");
    expect(translated.textContent).toBe("Thanks");
  });
});

describe("subtitle replay", () => {
  function replayFixture() {
    const fixture = contentFixture();
    fixture.context.testCue = cue;
    runInContext("activeSubtitleCue = testCue", fixture.context);
    fixture.video.isConnected = true;
    fixture.video.seekable = { length: 1, start: () => 0, end: () => 100 };
    fixture.video.playCount = 0;
    fixture.video.playbackRate = 1.25;
    const listeners = new Map();
    fixture.video.addEventListener = (name, handler) => {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(handler);
    };
    fixture.video.removeEventListener = (name, handler) => listeners.get(name)?.delete(handler);
    fixture.dispatch = (name) => { for (const handler of [...(listeners.get(name) || [])]) handler(); };
    fixture.listenerCount = () => [...listeners.values()].reduce((count, handlers) => count + handlers.size, 0);
    fixture.video.play = async () => { fixture.video.playCount++; };
    return fixture;
  }

  function navigationFixture() {
    const fixture = replayFixture();
    fixture.context.testCue = { ...cue, startTime: 5, endTime: 7, previousStartTime: 0, nextStartTime: 9 };
    runInContext("activeSubtitleCue = testCue", fixture.context);
    fixture.video.currentTime = 6;
    return fixture;
  }

  for (const [direction, destination] of [["previous", 0], ["next", 9]]) {
    test(`${direction} jumps to the adjacent line and refreshes without counting a replay`, async () => {
      const { context, video, pending } = navigationFixture();
      context.testDirection = direction;
      expect(await runInContext("navigateSubtitle(testContainer, testDirection)", context)).toBe(true);
      expect(video.currentTime).toBe(destination);
      expect(video.playCount).toBe(1);
      expect(pending.map(({ message }) => message.action)).toEqual(["getCurrentCue"]);
      expect(runInContext("activeSubtitleCue", context)).toBeNull();
      // Repeated clicks cannot seek using the old cue while the destination loads.
      expect(await runInContext("navigateSubtitle(testContainer, testDirection)", context)).toBe(false);
    });
  }

  test("navigation restores the user's speed after slow replay", async () => {
    const { context, video, listenerCount } = navigationFixture();
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    expect(video.playbackRate).toBe(0.75);
    expect(await runInContext('navigateSubtitle(testContainer, "next")', context)).toBe(true);
    expect(video.playbackRate).toBe(1.25);
    expect(listenerCount()).toBe(0);
  });

  test("navigation rejects unavailable boundaries and expired live positions", async () => {
    const { context, video } = navigationFixture();
    context.testCue.nextStartTime = null;
    expect(await runInContext('navigateSubtitle(testContainer, "next")', context)).toBe(false);
    video.seekable.start = () => 3;
    expect(await runInContext('navigateSubtitle(testContainer, "previous")', context)).toBe(false);
    expect(video.currentTime).toBe(6);
    expect(video.playCount).toBe(0);
  });

  test("navigation rejects stale episode cues and handles rejected playback", async () => {
    const { context, video } = navigationFixture();
    runInContext('window.location.href = "https://www.svtplay.se/video/another"', context);
    expect(await runInContext('navigateSubtitle(testContainer, "next")', context)).toBe(false);
    expect(video.currentTime).toBe(6);
    runInContext('window.location.href = "https://www.svtplay.se/video/example"', context);
    video.play = async () => { throw new Error("Playback blocked"); };
    expect(await runInContext('navigateSubtitle(testContainer, "next")', context)).toBe(false);
  });

  test("replays from the cue start and resumes playback", async () => {
    const { context, video } = replayFixture();
    expect(await runInContext("replayCurrentSubtitle(testContainer)", context)).toBe(true);
    expect(video.currentTime).toBe(1);
    expect(video.playCount).toBe(1);
    expect(video.playbackRate).toBe(1.25);
  });

  test("both replay buttons record one combined event per successful start", async () => {
    const { context, pending } = replayFixture();
    await runInContext("replayCurrentSubtitle(testContainer)", context);
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    const events = pending.map(({ message }) => message);
    expect(events).toHaveLength(2);
    expect(events.every((event) => event.action === "recordSubtitleReplay")).toBe(true);
    expect(events[0].eventId).not.toBe(events[1].eventId);
    expect(events[0].videoId).toBe("svt:example");
    expect(events[0].localDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(events[0]).not.toHaveProperty("mode");
    expect(events[0]).not.toHaveProperty("originalText");
    expect(events[0]).not.toHaveProperty("translatedText");
  });

  test("failed playback is not counted as listening practice", async () => {
    const { context, video, pending } = replayFixture();
    video.play = async () => { throw new Error("Blocked"); };
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    expect(pending).toHaveLength(0);
  });

  test("analytics failures never break replay", async () => {
    const { context, video } = replayFixture();
    context.chrome.runtime.sendMessage = () => { throw new Error("Unavailable"); };
    expect(await runInContext("replayCurrentSubtitle(testContainer)", context)).toBe(true);
    expect(video.playCount).toBe(1);
  });

  test("slow replay restores the original speed at the end of the cue", async () => {
    const { context, video, dispatch, listenerCount } = replayFixture();
    expect(await runInContext("replayCurrentSubtitle(testContainer, true)", context)).toBe(true);
    expect(video.currentTime).toBe(1);
    expect(video.playbackRate).toBe(0.75);
    dispatch("seeking");
    dispatch("ratechange");
    video.currentTime = 2.9;
    dispatch("timeupdate");
    expect(video.playbackRate).toBe(0.75);
    video.currentTime = 3;
    dispatch("timeupdate");
    expect(video.playbackRate).toBe(1.25);
    expect(listenerCount()).toBe(0);
  });

  test("repeated slow replay remembers the original speed, and normal replay restores it", async () => {
    const { context, video, listenerCount } = replayFixture();
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    expect(video.playbackRate).toBe(0.75);
    await runInContext("replayCurrentSubtitle(testContainer)", context);
    expect(video.playbackRate).toBe(1.25);
    expect(video.playCount).toBe(3);
    expect(listenerCount()).toBe(0);
  });

  for (const event of ["pause", "ended", "emptied", "abort", "error"]) {
    test(`restores speed and removes listeners on ${event}`, async () => {
      const { context, video, dispatch, listenerCount } = replayFixture();
      await runInContext("replayCurrentSubtitle(testContainer, true)", context);
      dispatch(event);
      expect(video.playbackRate).toBe(1.25);
      expect(listenerCount()).toBe(0);
    });
  }

  test("seeking outside the replayed line restores speed", async () => {
    const { context, video, dispatch } = replayFixture();
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    video.currentTime = 20;
    dispatch("seeking");
    expect(video.playbackRate).toBe(1.25);
  });

  test("a manual speed change is respected after the line ends", async () => {
    const { context, video, dispatch, listenerCount } = replayFixture();
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    video.playbackRate = 1.5;
    dispatch("ratechange");
    video.currentTime = 4;
    dispatch("timeupdate");
    expect(video.playbackRate).toBe(1.5);
    expect(listenerCount()).toBe(0);
  });

  test("resetting subtitles restores speed and removes listeners", async () => {
    const { context, video, listenerCount } = replayFixture();
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    runInContext("resetSubtitleSystem()", context);
    expect(video.playbackRate).toBe(1.25);
    expect(listenerCount()).toBe(0);
  });

  test("failed slow replay restores speed", async () => {
    const { context, video, listenerCount } = replayFixture();
    video.play = async () => { throw new Error("Playback blocked"); };
    expect(await runInContext("replayCurrentSubtitle(testContainer, true)", context)).toBe(false);
    expect(video.playbackRate).toBe(1.25);
    expect(listenerCount()).toBe(0);
  });

  test("an older rejected play request cannot cancel a newer slow replay", async () => {
    const { context, video, dispatch } = replayFixture();
    let rejectPlay;
    video.play = () => new Promise((resolve, reject) => { rejectPlay = reject; });
    const first = runInContext("replayCurrentSubtitle(testContainer, true)", context);
    video.play = async () => {};
    await runInContext("replayCurrentSubtitle(testContainer, true)", context);
    rejectPlay(new Error("Interrupted"));
    expect(await first).toBe(false);
    expect(video.playbackRate).toBe(0.75);
    video.currentTime = 3;
    dispatch("timeupdate");
    expect(video.playbackRate).toBe(1.25);
  });

  test("does not seek using a cue from a previous episode", async () => {
    const { context, video } = replayFixture();
    runInContext('window.location.href = "https://www.svtplay.se/video/another"', context);
    expect(await runInContext("replayCurrentSubtitle(testContainer)", context)).toBe(false);
    expect(video.currentTime).toBe(2);
    expect(video.playCount).toBe(0);
  });

  test("does not replay outside a live stream's seekable window", async () => {
    const { context, video } = replayFixture();
    video.seekable.start = () => 10;
    expect(await runInContext("replayCurrentSubtitle(testContainer)", context)).toBe(false);
    expect(video.currentTime).toBe(2);
    expect(video.playCount).toBe(0);
  });

  test("handles a rejected playback request", async () => {
    const { context, video } = replayFixture();
    video.play = async () => { throw new Error("Playback blocked"); };
    expect(await runInContext("replayCurrentSubtitle(testContainer)", context)).toBe(false);
  });
});
