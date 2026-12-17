import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};
const quietConsole = { log: noop, warn: noop, error: noop };
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// A Translator that reports the given progress steps while "downloading".
function fakeTranslator({ availability = "downloadable", steps = [0, 0.5, 1], fail = false } = {}) {
  const calls = { create: 0 };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  return {
    calls,
    release,
    api: {
      availability: async () => availability,
      async create({ monitor }) {
        calls.create += 1;
        const listeners = [];
        monitor?.({ addEventListener: (_name, handler) => listeners.push(handler) });
        await gate;
        for (const loaded of steps) for (const handler of listeners) handler({ loaded });
        if (fail) throw new Error("NetworkError");
        return { translate: async () => "Hello" };
      },
    },
  };
}

function fixture(translator) {
  const sent = [];
  const context = createContext({
    console: quietConsole,
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: {
        onRemoved: { addListener: noop }, onUpdated: { addListener: noop },
        sendMessage: async (_tabId, message) => { sent.push(message); },
      },
      storage: { session: { set: async () => {} } },
    },
  });
  context.self = context;
  context.Translator = translator.api;
  runInContext(backgroundSource, context);
  context.testState = {
    videoId: "svt:example", subtitleUrl: "track.vtt", sourceLanguage: "sv", targetLanguage: "en",
    subtitles: [{ startTime: 1, endTime: 3, text: "Hej" }], cache: {}, translator: null,
  };
  runInContext("tabState.set(1, testState)", context);
  const statuses = () => sent.filter((message) => message.action === "translationModelStatus");
  return { context, statuses };
}

describe("translation model download", () => {
  test("tells the tab while the model downloads, in whole percent, then that it is ready", async () => {
    const translator = fakeTranslator();
    const { context, statuses } = fixture(translator);
    const pending = runInContext("translateSubtitleText(1, 'Hej')", context);
    await tick();
    expect(statuses()).toEqual([
      { action: "translationModelStatus", status: "downloading", progress: 0, sourceLanguage: "sv", targetLanguage: "en" },
    ]);
    translator.release();
    expect((await pending).translatedText).toBe("Hello");
    expect(statuses().map((message) => message.progress ?? message.status)).toEqual([0, 50, 100, "ready"]);
  });

  test("says nothing when the model is already on the device", async () => {
    const translator = fakeTranslator({ availability: "available", steps: [] });
    translator.release();
    const { context, statuses } = fixture(translator);
    expect((await runInContext("translateSubtitleText(1, 'Hej')", context)).translatedText).toBe("Hello");
    expect(statuses()).toEqual([]);
  });

  test("reports a failed download", async () => {
    const translator = fakeTranslator({ fail: true });
    translator.release();
    const { context, statuses } = fixture(translator);
    expect((await runInContext("translateSubtitleText(1, 'Hej')", context)).translatedText).toBe("Hej");
    expect(statuses().at(-1)).toMatchObject({ status: "failed", sourceLanguage: "sv", targetLanguage: "en" });
  });

  test("subtitles that arrive during a download share it instead of starting another", async () => {
    const translator = fakeTranslator();
    const { context, statuses } = fixture(translator);
    const first = runInContext("translateSubtitleText(1, 'Hej')", context);
    await tick();
    const second = runInContext("translateSubtitleText(1, 'Hej då')", context);
    await tick();
    translator.release();
    expect((await first).translatedText).toBe("Hello");
    expect((await second).translatedText).toBe("Hello");
    expect(translator.calls.create).toBe(1);
    expect(statuses().filter((message) => message.progress === 0)).toHaveLength(1);
  });
});
