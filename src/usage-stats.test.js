import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};
const DAY = 24 * 60 * 60 * 1000;
const POPUP = "chrome-extension://lingon/popup.html";
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

function fixture(stored = {}, { reportStatus = 200 } = {}) {
  const store = { licenseInstallationId: "installation-12345678", ...stored };
  const posts = [];
  const listeners = {};
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, crypto,
    fetch: async (url, init = {}) => {
      posts.push({ url, body: init.body ? JSON.parse(init.body) : undefined });
      const ok = !url.endsWith("/usage-report") || reportStatus < 300;
      return {
        ok, status: url.endsWith("/usage-report") ? reportStatus : 200,
        json: async () => ({ url: "https://checkout.stripe.com/session" }),
      };
    },
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: {
        onMessage: { addListener: noop },
        onInstalled: { addListener: noop },
        onStartup: { addListener: (listener) => { listeners.startup = listener; } },
        getManifest: () => ({ version: "2.1" }),
        getURL: (path) => `chrome-extension://lingon/${path}`,
      },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        onChanged: { addListener: (listener) => { listeners.changed = listener; } },
        session: { get: async () => ({}), set: async () => {} },
        local: {
          get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, store[key]])),
          set: async (values) => { Object.assign(store, structuredClone(values)); },
          remove: async (keys) => { for (const key of [keys].flat()) delete store[key]; },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  runInContext(`
    getVideoContextForRequest = async (tabId, sender, request) => ({ videoId: request.videoId });
    fetchSubtitle = async () => [{ startTime: 1, endTime: 3, text: "Hej" }];
  `, context);
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await runInContext("usageQueue", context);
      for (let j = 0; j < 20; j++) await Promise.resolve();
    }
  };
  context.message = (request, sender = { tab: { id: 1 } }) => runInContext("handleRuntimeMessage", context)(request, sender);
  const reports = () => posts.filter((post) => post.url.endsWith("/usage-report"));
  return { context, store, posts, reports, listeners, settle };
}

const today = () => dayOf(Date.now());
const yesterday = () => dayOf(Date.now() - DAY);
const finishedDay = (day, extra = {}) => ({
  day, version: "2.0.6", access: "trial", sites: ["svt"],
  lockedVideo: false, popupOpened: true, clickedBuy: false, ...extra,
});

describe("recording a day's usage", () => {
  test("loading subtitles records the site", async () => {
    const { context, store, settle } = fixture();
    const result = await runInContext(
      `handleLoadSubtitle(1, {}, { videoId: "svt:example", subtitleUrl: "track.vtt" })`, context);
    expect(result.loaded).toBe(true);
    await settle();
    expect(store.usageDay).toMatchObject({
      day: today(), version: "2.1", access: "trial", sites: ["svt"],
      lockedVideo: false, popupOpened: false, clickedBuy: false,
    });
  });

  test("a locked-out videoFound records a locked video on that site", async () => {
    const { context, store, settle } = fixture({ trialStartedAt: Date.now() - 8 * DAY });
    const result = await context.message({ action: "videoFound", videoId: "urplay:1" });
    expect(result).toMatchObject({ licenseRequired: true });
    await settle();
    expect(store.usageDay).toMatchObject({ access: "ended", sites: ["urplay"], lockedVideo: true });
  });

  test("only the popup's own status request counts as opening the popup", async () => {
    const { context, store, settle } = fixture();
    await context.message({ action: "getLicenseStatus" }, { url: "https://www.svtplay.se/video/1", tab: { id: 1 } });
    await context.message({ action: "videoFound", videoId: "svt:1" });
    await settle();
    expect(store.usageDay?.popupOpened ?? false).toBe(false);
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(store.usageDay.popupOpened).toBe(true);
  });

  test("clicking Buy is recorded and tags the checkout with the installation", async () => {
    const { context, store, posts, settle } = fixture();
    await context.message({ action: "createCheckout" }, { url: POPUP });
    await settle();
    expect(store.usageDay.clickedBuy).toBe(true);
    const checkout = posts.find((post) => post.url.endsWith("/create-checkout"));
    expect(checkout.body).toEqual({ installationId: "installation-12345678" });
  });

  test("a paid installation is recorded as paid", async () => {
    const { context, store, settle } = fixture({
      licenseKey: "LINGON-KEY", licenseValidatedAt: Date.now(), trialStartedAt: Date.now() - 30 * DAY,
    });
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(store.usageDay.access).toBe("paid");
  });

  test("an installation that has not watched yet is recorded as not started", async () => {
    const { context, store, settle } = fixture();
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(store.usageDay.access).toBe("not_started");
  });
});

describe("sending a finished day", () => {
  test("a new day sends the previous one once, with nothing about what was watched", async () => {
    const { context, store, reports, settle } = fixture({ usageDay: finishedDay(yesterday()) });
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(reports()).toHaveLength(1);
    expect(reports()[0].body).toEqual({ installationId: "installation-12345678", ...finishedDay(yesterday()) });
    expect(Object.keys(reports()[0].body).sort()).toEqual(
      ["access", "clickedBuy", "day", "installationId", "lockedVideo", "popupOpened", "sites", "version"]);
    expect(store.usagePending).toBeUndefined();
    expect(store.usageDay.day).toBe(today());
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(reports()).toHaveLength(1);
  });

  test("a failed send is kept, and only the newest finished day is retried", async () => {
    const older = finishedDay(dayOf(Date.now() - 3 * DAY));
    const { context, store, reports, settle } = fixture({ usageDay: older }, { reportStatus: 500 });
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(reports()).toHaveLength(1);
    expect(store.usagePending).toEqual(older);
    // The next active day finishes today's record; it replaces the unsent one.
    const newer = finishedDay(yesterday(), { sites: ["youtube"] });
    store.usageDay = newer;
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    await settle();
    expect(store.usagePending).toEqual(newer);
    expect(reports().at(-1).body.day).toBe(yesterday());
  });

  test("starting the browser sends a finished day", async () => {
    const { store, reports, listeners, settle } = fixture({ usageDay: finishedDay(yesterday()) });
    listeners.startup();
    await settle();
    expect(reports()).toHaveLength(1);
    expect(store.usageDay).toBeUndefined();
  });

  test("starting the browser leaves today's record alone", async () => {
    const { store, reports, listeners, settle } = fixture({ usageDay: finishedDay(today()) });
    listeners.startup();
    await settle();
    expect(reports()).toHaveLength(0);
    expect(store.usageDay.day).toBe(today());
  });
});

describe("turning usage stats off", () => {
  test("nothing is recorded or sent", async () => {
    const { context, store, reports, listeners, settle } = fixture({
      usageStatsEnabled: false, usagePending: finishedDay(yesterday()),
    });
    await context.message({ action: "getLicenseStatus" }, { url: POPUP });
    listeners.startup();
    await settle();
    expect(store.usageDay).toBeUndefined();
    expect(reports()).toHaveLength(0);
  });

  test("switching it off deletes what was kept", async () => {
    const { store, listeners, settle } = fixture({
      usageDay: finishedDay(today()), usagePending: finishedDay(yesterday()),
    });
    store.usageStatsEnabled = false;
    listeners.changed({ usageStatsEnabled: { newValue: false } }, "local");
    await settle();
    expect(store.usageDay).toBeUndefined();
    expect(store.usagePending).toBeUndefined();
  });
});

describe("a locked-out page still says a video was opened", () => {
  test("the background records it only when access has ended", async () => {
    const ended = fixture({ trialStartedAt: Date.now() - 8 * DAY });
    expect(await ended.context.message({ action: "videoOpened", videoId: "svt:1" })).toEqual({ ok: true });
    await ended.settle();
    expect(ended.store.usageDay).toMatchObject({ access: "ended", sites: ["svt"], lockedVideo: true });

    const running = fixture({ trialStartedAt: Date.now() - DAY });
    expect(await running.context.message({ action: "videoOpened", videoId: "svt:1" })).toEqual({ ok: true });
    await running.settle();
    expect(running.store.usageDay).toBeUndefined();
  });
});

const contentSource = readFileSync(new URL("./content.js", import.meta.url), "utf8");

// A page whose <video> never appears is enough: the message must not depend on it.
function pageFixture({ subtitlesEnabled }) {
  const location = { href: "https://www.svtplay.se/video/abc123/program", hostname: "www.svtplay.se" };
  const storage = { subtitlesEnabled };
  const messages = [];
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, location, crypto,
    setTimeout: () => 0, clearTimeout: noop, setInterval: noop,
    PerformanceObserver: class { observe() {} },
    MutationObserver: class { observe() {} disconnect() {} },
    Node: { ELEMENT_NODE: 1 },
    document: {
      body: {}, querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null, addEventListener: noop,
    },
    window: { location, innerWidth: 1280, addEventListener: noop },
    chrome: {
      storage: {
        local: {
          get: (keys, callback) => {
            const values = Object.fromEntries([keys].flat().map((key) => [key, storage[key]]));
            if (callback) callback(values);
            return Promise.resolve(values);
          },
          set: (values) => Object.assign(storage, values),
        },
        onChanged: { addListener: noop },
      },
      runtime: {
        onMessage: { addListener: noop },
        sendMessage: (message, callback) => { messages.push(message); callback?.({ ok: true }); },
      },
    },
  });
  runInContext(contentSource, context);
  const opened = () => messages.filter((message) => message.action === "videoOpened");
  return { context, location, opened };
}

describe("the video page with subtitles switched off", () => {
  const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

  test("opening a video sends one videoOpened with its ID", async () => {
    const { opened } = pageFixture({ subtitlesEnabled: false });
    await flush();
    expect(opened()).toEqual([{ action: "videoOpened", videoId: "svt:abc123" }]);
  });

  test("moving to another video sends another", async () => {
    const { context, location, opened } = pageFixture({ subtitlesEnabled: false });
    await flush();
    location.href = "https://www.svtplay.se/video/def456/program";
    runInContext("handleVideoIdChange()", context);
    await flush();
    expect(opened().map((message) => message.videoId)).toEqual(["svt:abc123", "svt:def456"]);
  });

  test("with subtitles on, videoFound already covers it", async () => {
    const { opened } = pageFixture({ subtitlesEnabled: true });
    await flush();
    expect(opened()).toEqual([]);
  });
});

describe("the Settings switch", () => {
  const storage = (initial = {}) => {
    const store = { ...initial };
    return {
      store,
      get: async (key) => ({ [key]: store[key] }),
      set: async (values) => { Object.assign(store, values); },
      remove: async (key) => { delete store[key]; },
    };
  };

  test("is on until someone turns it off", async () => {
    const { getUsageStatsEnabled } = await import("./data/usage-stats.ts");
    expect(await getUsageStatsEnabled(storage())).toBe(true);
    expect(await getUsageStatsEnabled(storage({ usageStatsEnabled: false }))).toBe(false);
  });

  test("off is stored as false, on removes the setting", async () => {
    const { setUsageStatsEnabled } = await import("./data/usage-stats.ts");
    const local = storage();
    await setUsageStatsEnabled(local, false);
    expect(local.store).toEqual({ usageStatsEnabled: false });
    await setUsageStatsEnabled(local, true);
    expect(local.store).toEqual({});
  });
});

describe("what people are told", () => {
  // Buyers can be matched to their usage through Stripe, so it isn't anonymous.
  const settings = readFileSync(new URL("./settings.tsx", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const changelog = readFileSync(new URL("./data/changelog.ts", import.meta.url), "utf8");

  test("nothing calls the usage stats anonymous", () => {
    for (const text of [settings, readme, changelog]) expect(text).not.toMatch(/anonymous usage/i);
  });

  test("Settings names every field and the link to a purchase", () => {
    for (const phrase of ["version", "trial", "which sites", "opened the popup", "clicked Buy",
      "opened a video after your trial ended", "Never what you watch", "not your name or email",
      "the purchase is linked to that ID"]) {
      expect(settings).toContain(phrase);
    }
  });
});
