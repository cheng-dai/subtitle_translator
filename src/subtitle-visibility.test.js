import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const contentSource = readFileSync(new URL("./content.js", import.meta.url), "utf8");
const explanationsSource = readFileSync(new URL("./subtitle-explanations.js", import.meta.url), "utf8");
const noop = () => {};
const quietConsole = { log: noop, warn: noop, error: noop };
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

// Minimal DOM element: enough to build the overlay, move and remove nodes, and
// dispatch events to the real handlers.
function element(tagName = "div") {
  const listeners = new Map();
  return {
    tagName, dataset: {}, children: [], attributes: {}, style: {},
    parentElement: null, isConnected: false, textContent: "",
    appendChild(child) {
      child.parentElement?.children.splice(child.parentElement.children.indexOf(child), 1);
      this.children.push(child);
      child.parentElement = this;
      child.isConnected = true;
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
      this.parentElement = null;
      this.isConnected = false;
    },
    append(...children) { for (const child of children) this.appendChild(child); },
    replaceChildren() { this.children = []; },
    setAttribute(name, value) {
      this.attributes[name] = value;
      if (name.startsWith("data-")) {
        this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value;
      }
    },
    addEventListener(name, handler) {
      if (!listeners.has(name)) listeners.set(name, []);
      listeners.get(name).push(handler);
    },
    async dispatch(name, properties = {}) {
      const event = { target: this, stopPropagation: noop, preventDefault: noop, ...properties };
      for (const handler of listeners.get(name) || []) await handler(event);
    },
    focus() { this.focused = true; },
    closest() { return this.tagName === "button" ? this : null; },
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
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
}

function fixture({ stored = {}, href = "https://www.svtplay.se/video/example" } = {}) {
  const storage = { ...stored };
  const writes = [];
  const messages = [];
  const location = { href, hostname: new URL(href).hostname };
  const player = element();
  const documentListeners = [];
  // Like a real <video>: play() and pause() change paused and fire an event
  // that does not bubble, so only capturing document listeners hear it.
  const video = {
    currentTime: 2, isConnected: true, parentElement: player, closest: () => player, paused: false,
    getBoundingClientRect: () => ({ top: 0, left: 0, right: 800, bottom: 450, width: 800, height: 450 }),
    play() { this.paused = false; this.fire("play"); return Promise.resolve(); },
    pause() { this.paused = true; this.fire("pause"); },
    fire(name) {
      for (const entry of documentListeners) {
        if (entry.name === name && entry.capture) entry.handler({ type: name, target: video });
      }
    },
  };
  const context = createContext({
    console: quietConsole, URL, location, crypto,
    setTimeout: () => 0, clearTimeout: noop, setInterval: noop,
    PerformanceObserver: class { observe() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    Node: { ELEMENT_NODE: 1 },
    document: {
      body: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
      addEventListener: (name, handler, capture) => documentListeners.push({ name, handler, capture }),
      createElement: element,
    },
    window: { location, innerWidth: 1280, addEventListener: noop },
    chrome: {
      storage: {
        local: {
          get: (keys, callback) => callback?.(Object.fromEntries(keys.map((key) => [key, storage[key]]))),
          set: (values) => { Object.assign(storage, values); writes.push(values); },
          remove: (key) => { delete storage[key]; writes.push({ removed: key }); },
        },
        onChanged: { addListener: (callback) => { context.storageChanged = callback; } },
      },
      runtime: {
        onMessage: { addListener: (listener) => { context.messageListener = listener; } },
        // videoOpened is the usage-stats ping a page sends while subtitles are
        // off (usage-stats.test.js); these tests follow the overlay's own requests.
        sendMessage: (message, respond) => {
          if (message.action !== "videoOpened") messages.push({ message, respond });
        },
      },
    },
  });
  runInContext(contentSource, context);
  const container = element();
  context.testVideo = video;
  context.testContainer = container;
  runInContext("ensureSubtitleContent(testContainer)", context);
  player.appendChild(container);
  runInContext(
    "currentVideo = testVideo; currentSubtitleContainer = testContainer; applySubtitleVisibility(); syncPlayPauseButton()",
    context,
  );
  const find = (name) => container.querySelector(`[data-${name}]`);
  return { context, container, player, video, storage, writes, messages, find };
}

const cue = {
  videoId: "svt:example", cueId: "cue1", originalText: "Hej", translatedText: "",
  startTime: 1, endTime: 3, targetLanguage: "en", sourceLanguage: "sv",
};

describe("subtitle control layout", () => {
  test("replay on the left, previous, play/pause and next in the centre, Explain on the right", () => {
    const { container, find } = fixture();
    const controls = find("subtitle-controls");
    const playback = find("subtitle-playback");
    const navigation = find("subtitle-navigation");
    const tools = find("subtitle-tools");
    expect(controls.children.slice(0, 3)).toEqual([playback, navigation, tools]);
    expect(playback.children.map((button) => button.textContent)).toEqual(["↺", "↺ 0.75×"]);
    expect(find("subtitle-replay").attributes["aria-label"]).toBe("Replay current subtitle");
    expect(navigation.children.map((button) => button.dataset)).toEqual([
      expect.objectContaining({ subtitlePrevious: "true" }),
      expect.objectContaining({ subtitlePlayPause: "true" }),
      expect.objectContaining({ subtitleNext: "true" }),
    ]);
    // Explain (attached by its own script) is the only thing on the right.
    expect(tools.children).toHaveLength(0);
    // The display controls share the overlay's top-right corner.
    const corner = find("subtitle-corner");
    expect(corner.parentElement).toBe(container);
    expect(corner.children.map((button) => button.textContent)).toEqual(["文A", "−"]);
    const hide = find("subtitle-hide");
    expect(hide.attributes["aria-label"]).toBe("Hide subtitles");
  });
});

describe("play and pause in the subtitles", () => {
  test("pauses a playing video and plays it again", async () => {
    const { video, find } = fixture();
    const button = find("subtitle-play-pause");
    expect(button.disabled).toBe(false);
    expect(button.attributes["aria-label"]).toBe("Pause");
    await button.dispatch("click");
    expect(video.paused).toBe(true);
    expect(button.attributes["aria-label"]).toBe("Play");
    expect(button.title).toBe("Play");
    await button.dispatch("click");
    expect(video.paused).toBe(false);
    expect(button.attributes["aria-label"]).toBe("Pause");
  });

  test("follows play and pause from the player's own controls", () => {
    const { video, find } = fixture();
    const button = find("subtitle-play-pause");
    const playingIcon = button.textContent;
    video.pause();
    expect(button.attributes["aria-label"]).toBe("Play");
    expect(button.textContent).not.toBe(playingIcon);
    video.play();
    expect(button.attributes["aria-label"]).toBe("Pause");
    expect(button.textContent).toBe(playingIcon);
  });

  test("stays usable while there is no subtitle to move between", () => {
    const { context, find } = fixture();
    context.testCue = cue;
    runInContext("setBilingualSubtitleText(testContainer, testCue)", context);
    expect(find("subtitle-previous").disabled).toBe(true);
    expect(find("subtitle-play-pause").disabled).toBe(false);
    runInContext("setTranslatedSubtitleText(testContainer, 'Loading')", context);
    expect(find("subtitle-play-pause").disabled).toBe(false);
  });
});

describe("resizing the subtitles", () => {
  const startResize = async () => {
    const setup = fixture();
    const windowListeners = [];
    setup.context.window.addEventListener = (name, handler, capture) => windowListeners.push({ name, handler, capture });
    setup.context.window.removeEventListener = (name, handler) => {
      const index = windowListeners.findIndex((entry) => entry.name === name && entry.handler === handler);
      if (index >= 0) windowListeners.splice(index, 1);
    };
    const handle = setup.container.children.find((child) => child.dataset.subtitleResizeHandle === "bottom-right");
    await handle.dispatch("mousedown", { button: 0, clientX: 100, clientY: 100 });
    const listener = (name) => windowListeners.find((entry) => entry.name === name);
    return { ...setup, windowListeners, listener };
  };

  test("a release over subtitle words still ends the resize", async () => {
    const { context, listener, windowListeners, writes } = await startResize();
    // Words and buttons stop mouseup from bubbling, so it is caught on the way down.
    expect(listener("mouseup").capture).toBe(true);
    listener("mousemove").handler({ buttons: 1, clientX: 160, clientY: 160, preventDefault: noop });
    listener("mouseup").handler({ preventDefault: noop });
    expect(runInContext("isResizingSubtitle", context)).toBe(false);
    expect(windowListeners).toHaveLength(0);
    expect(writes.some((value) => "fontScale" in value)).toBe(true);
  });

  test("every corner resizes, growing when dragged outward", async () => {
    const { context, container } = fixture();
    const handles = container.children.filter((child) => child.className === "subtitle-resize-handle");
    expect(handles.map((handle) => handle.dataset.subtitleResizeHandle).sort())
      .toEqual(["bottom-left", "bottom-right", "top-left", "top-right"]);
    const outward = { "bottom-right": [1, 1], "bottom-left": [-1, 1], "top-right": [1, -1], "top-left": [-1, -1] };
    for (const handle of handles) {
      runInContext("fontScale = 1", context);
      const moves = [];
      context.window.addEventListener = (name, handler) => { if (name === "mousemove") moves.push(handler); };
      context.window.removeEventListener = noop;
      await handle.dispatch("mousedown", { button: 0, clientX: 500, clientY: 500 });
      const [x, y] = outward[handle.dataset.subtitleResizeHandle];
      moves[0]({ buttons: 1, clientX: 500 + 50 * x, clientY: 500 + 50 * y, preventDefault: noop });
      expect(runInContext("fontScale", context)).toBeCloseTo(1.2);
      runInContext("isResizingSubtitle = false", context);
    }
  });

  test("resizing changes the size gradually", async () => {
    const { context, listener } = await startResize();
    listener("mousemove").handler({ buttons: 1, clientX: 150, clientY: 150, preventDefault: noop });
    // 50px of diagonal movement: a fifth of a step, not half.
    expect(runInContext("fontScale", context)).toBeCloseTo(1.2);
  });

  test("the overlay keeps room above it for the corner buttons", () => {
    const { context } = fixture();
    context.edgeVideo = { getBoundingClientRect: () => ({ top: 0, bottom: 600, left: 0, right: 1000, width: 1000, height: 600 }) };
    context.edgeBox = {
      style: {}, dataset: {},
      getBoundingClientRect: () => ({ top: 10, bottom: 110, left: 200, right: 800, width: 600, height: 100 }),
    };
    runInContext("ensureSubtitleIsInsideVideo(edgeVideo, edgeBox)", context);
    // 600 tall player, 100 tall box, 32px kept free at the top.
    expect(context.edgeBox.style.bottom).toBe("468px");
  });

  test("a missed release stops the resize instead of following the pointer", async () => {
    const { context, container, listener, windowListeners } = await startResize();
    const sizeBefore = container.style.fontSize;
    listener("mousemove").handler({ buttons: 0, clientX: 400, clientY: 400, preventDefault: noop });
    expect(runInContext("isResizingSubtitle", context)).toBe(false);
    expect(container.style.fontSize).toBe(sizeBefore);
    expect(windowListeners).toHaveLength(0);
  });
});

describe("update note", () => {
  const notice = { version: "1.9", previousVersion: "1.8" };
  const showCue = (context) => {
    context.testCue = cue;
    runInContext("setBilingualSubtitleText(testContainer, testCue)", context);
  };

  test("appears above the subtitles after an update, and × dismisses it everywhere", async () => {
    const { context, find, writes, messages } = fixture({ stored: { updateNotice: notice } });
    showCue(context);
    const note = find("lingon-update-notice");
    expect(note.children[0].textContent).toBe("Lingon updated to 1.9");
    await find("update-notice-close").dispatch("click");
    expect(find("lingon-update-notice")).toBeNull();
    expect(writes).toContainEqual({ removed: "updateNotice" });
    expect(messages).toHaveLength(0);
  });

  test("What's new opens the changes page and ends the note", async () => {
    const { context, find, messages } = fixture({ stored: { updateNotice: notice } });
    showCue(context);
    await find("update-notice-open").dispatch("click");
    expect(messages.map(({ message }) => message.action)).toEqual(["openWhatsNew"]);
    expect(find("lingon-update-notice")).toBeNull();
  });

  test("does not appear without an update, and leaves when another tab dismisses it", () => {
    const quiet = fixture();
    showCue(quiet.context);
    expect(quiet.find("lingon-update-notice")).toBeNull();

    const { context, find } = fixture({ stored: { updateNotice: notice } });
    showCue(context);
    context.storageChanged({ updateNotice: { oldValue: notice, newValue: undefined } }, "local");
    expect(find("lingon-update-notice")).toBeNull();
  });
});

describe("subtitle text area", () => {
  test("only the words block dragging; blank space beside a short line reaches the overlay", async () => {
    const { find } = fixture();
    const pair = find("subtitle-text-pair");
    const word = { nodeType: 1, closest: (selector) => selector.includes("data-original-subtitle-text") ? word : null };
    const textNode = { nodeType: 3, parentElement: word };
    const blankRow = { nodeType: 1, closest: () => null };
    for (const [target, expected] of [[word, true], [textNode, true], [blankRow, false]]) {
      let stopped = false;
      await pair.dispatch("mousedown", { target, stopPropagation: () => { stopped = true; } });
      expect(stopped).toBe(expected);
    }
  });
});

describe("active states", () => {
  test("the 0.75× button stays marked while a slow replay runs", () => {
    const { context, find } = fixture();
    const listeners = {};
    context.slowVideo = {
      playbackRate: 1, currentTime: 1,
      addEventListener: (name, listener) => { listeners[name] = listener; },
      removeEventListener: noop,
    };
    context.slowCue = { startTime: 1, endTime: 3, videoId: "svt:example" };
    runInContext("currentVideo = slowVideo; startSlowReplay(slowVideo, slowCue)", context);
    expect(find("subtitle-slow-replay").dataset.active).toBe("true");
    listeners.pause();
    expect(find("subtitle-slow-replay").dataset.active).toBe("false");
  });

  test("the translation button reports on while the translation is shown", async () => {
    const { find } = fixture();
    const toggle = find("subtitle-translation-toggle");
    expect(toggle.attributes["aria-pressed"]).toBe("true");
    await toggle.dispatch("click");
    expect(toggle.attributes["aria-pressed"]).toBe("false");
  });
});

describe("Explain state", () => {
  test("Explain is on while its panel is open", async () => {
    const container = element();
    const controls = element();
    controls.dataset.subtitleControls = "true";
    const textPair = element();
    textPair.dataset.subtitleTextPair = "true";
    container.appendChild(textPair);
    container.appendChild(controls);
    const context = createContext({
      document: { createElement: element, addEventListener: noop, removeEventListener: noop },
      window: { getSelection: () => null },
    });
    context.globalThis = context;
    runInContext(explanationsSource, context);
    const cue = { videoId: "svt:example", cueId: "c1", originalText: "Hej", startTime: 1 };
    context.LingonExplanations.attach(container, {
      getCue: () => cue, getVideo: () => null,
      request: async () => ({ explanation: "Hello." }),
    });
    const explain = controls.querySelector("[data-subtitle-explain]");
    expect(explain.attributes["aria-expanded"]).toBe("false");
    await explain.dispatch("click");
    expect(explain.attributes["aria-expanded"]).toBe("true");
    await container.querySelector("[data-explanation-close]").dispatch("click");
    expect(explain.attributes["aria-expanded"]).toBe("false");
  });
});

describe("hiding the translation", () => {
  test("hides the translation line everywhere and remembers it", async () => {
    const { container, find, storage } = fixture();
    const toggle = find("subtitle-translation-toggle");
    await toggle.dispatch("click");
    expect(container.dataset.translationHidden).toBe("true");
    expect(toggle.attributes["aria-label"]).toBe("Translation");
    expect(toggle.attributes["aria-pressed"]).toBe("false");
    expect(toggle.title).toBe("Show translation");
    expect(storage.subtitleTranslationHidden).toBe(true);
  });

  test("restores a remembered choice when the overlay is built", () => {
    const { container, find } = fixture({ stored: { subtitleTranslationHidden: true } });
    expect(container.dataset.translationHidden).toBe("true");
    expect(find("subtitle-translation-toggle").attributes["aria-pressed"]).toBe("false");
  });

  test("does not request translations while hidden, and loads the current one when shown", async () => {
    const { context, find, messages } = fixture({ stored: { subtitleTranslationHidden: true } });
    runInContext("handleTimeUpdate(testVideo, testContainer)", context);
    messages.shift().respond(cue);
    await settle();
    expect(messages.map((entry) => entry.message.action)).toEqual([]);

    await find("subtitle-translation-toggle").dispatch("click");
    expect(messages.map((entry) => entry.message.action)).toEqual(["getCurrentSubtitle"]);
    messages.shift().respond({ ...cue, translatedText: "Hello" });
    await settle();
    expect(find("translated-subtitle-text").textContent).toBe("Hello");
    // The original line stayed on screen throughout.
    expect(find("original-subtitle-text").textContent).toBe("Hej");
  });
});

describe("hiding the whole overlay", () => {
  test("hides the overlay, leaves a restore button on the player, and remembers it for this site", async () => {
    const { container, player, find, storage } = fixture({ stored: { subtitleOverlayHidden: { youtube: false } } });
    await find("subtitle-hide").dispatch("click");
    expect(container.dataset.userHidden).toBe("true");
    const restore = player.children.find((child) => child.id === "lingon-show-subtitles");
    expect(restore.textContent).toBe("Show subtitles");
    expect(restore.focused).toBe(true);
    expect(storage.subtitleOverlayHidden).toEqual({ youtube: false, svt: true });

    await restore.dispatch("click");
    expect(container.dataset.userHidden).toBe("false");
    expect(restore.isConnected).toBe(false);
    expect(storage.subtitleOverlayHidden).toEqual({ youtube: false, svt: false });
  });

  test("hiding on one site does not hide another", () => {
    const youtubeHidden = { subtitleOverlayHidden: { youtube: true } };
    expect(fixture({ stored: youtubeHidden }).container.dataset.userHidden).toBe("false");
    const onYouTube = fixture({ stored: youtubeHidden, href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" });
    expect(onYouTube.container.dataset.userHidden).toBe("true");
    expect(onYouTube.player.children.some((child) => child.id === "lingon-show-subtitles")).toBe(true);
  });

  test("a change made in another tab is applied here", () => {
    const { context, container, player } = fixture();
    context.storageChanged({ subtitleOverlayHidden: { newValue: { svt: true } } }, "local");
    expect(container.dataset.userHidden).toBe("true");
    context.storageChanged({ subtitleOverlayHidden: { newValue: { svt: false } } }, "local");
    expect(container.dataset.userHidden).toBe("false");
    expect(player.children.some((child) => child.id === "lingon-show-subtitles")).toBe(false);
  });

  test("the restore button fades when idle and wakes on player activity", async () => {
    let fireIdle = null;
    const { context, player, find } = fixture();
    context.setTimeout = (callback) => { fireIdle = callback; return 1; };
    await find("subtitle-hide").dispatch("click");
    const restore = player.children.find((child) => child.id === "lingon-show-subtitles");
    expect(restore.dataset.idle).toBe("false");
    fireIdle();
    expect(restore.dataset.idle).toBe("true");
    await player.dispatch("pointermove");
    expect(restore.dataset.idle).toBe("false");
  });

  test("a hidden overlay is not repositioned while it measures 0×0", () => {
    const { context, container } = fixture();
    container.style.bottom = "20%";
    runInContext("ensureSubtitleIsInsideVideo(testVideo, testContainer)", context);
    expect(container.style.bottom).toBe("20%");
  });

  test("resetting the subtitle system removes the restore button", async () => {
    const { context, player, find } = fixture();
    await find("subtitle-hide").dispatch("click");
    runInContext("resetSubtitleSystem()", context);
    expect(player.children.some((child) => child.id === "lingon-show-subtitles")).toBe(false);
  });
});

describe("translation model download", () => {
  const downloading = {
    action: "translationModelStatus", status: "downloading", progress: 42, sourceLanguage: "sv", targetLanguage: "en",
  };

  function showCue() {
    const setup = fixture();
    runInContext("handleTimeUpdate(testVideo, testContainer)", setup.context);
    setup.messages.shift().respond(cue);
    return setup;
  }

  test("shows download progress in the translation line, then the translation once it arrives", async () => {
    const { context, find, messages } = showCue();
    await settle();
    context.messageListener(downloading, {}, noop);
    const line = find("translated-subtitle-text");
    expect(line.textContent).toBe("Downloading the Swedish → English translation model… 42%");
    expect(line.dataset.translationStatus).toBe("true");
    // The next cue, still without a translation, keeps the message.
    messages.shift().respond(cue);
    await settle();
    expect(line.textContent).toBe("Downloading the Swedish → English translation model… 42%");

    context.messageListener({ ...downloading, status: "ready" }, {}, noop);
    expect(line.textContent).toBe("");
    expect(line.dataset.translationStatus).toBeUndefined();
  });

  test("a translation replaces the message", async () => {
    const { context, find, messages } = showCue();
    await settle();
    context.messageListener(downloading, {}, noop);
    messages.shift().respond({ ...cue, translatedText: "Hello" });
    await settle();
    expect(find("translated-subtitle-text").textContent).toBe("Hello");
    expect(find("translated-subtitle-text").dataset.translationStatus).toBeUndefined();
    context.messageListener({ ...downloading, status: "ready" }, {}, noop);
    expect(find("translated-subtitle-text").textContent).toBe("Hello");
  });

  test("says when the download failed", async () => {
    const { context, find } = showCue();
    await settle();
    context.messageListener({ ...downloading, status: "failed" }, {}, noop);
    expect(find("translated-subtitle-text").textContent)
      .toBe("Couldn’t download the Swedish → English translation model. Check your connection.");
  });

  test("does not draw over an empty overlay between subtitles", () => {
    const { context, find } = fixture();
    context.messageListener(downloading, {}, noop);
    expect(find("translated-subtitle-text").textContent).toBe("");
  });
});
