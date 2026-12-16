import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};
const DAY = 24 * 60 * 60 * 1000;

function fixture(stored = {}, subtitles = [{ startTime: 1, endTime: 3, text: "Hej" }]) {
  const store = { licenseInstallationId: "installation-12345678", ...stored };
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, crypto,
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        session: { get: async () => ({}), set: async () => {} },
        local: {
          get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, store[key]])),
          set: async (values) => { Object.assign(store, values); },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  context.testSubtitles = subtitles;
  runInContext(`
    getVideoContextForRequest = async () => ({ videoId: "svt:example" });
    fetchSubtitle = async () => testSubtitles;
  `, context);
  const status = () => runInContext("getLicenseStatus()", context);
  const load = () => runInContext(`handleLoadSubtitle(1, {}, { videoId: "svt:example", subtitleUrl: "track.vtt" })`, context);
  return { context, store, status, load };
}

describe("free trial", () => {
  test("lasts seven days", () => {
    const { context } = fixture();
    expect(runInContext("TRIAL_DURATION_MS", context)).toBe(7 * DAY);
  });

  test("does not start at install", async () => {
    const { context, store, status } = fixture();
    delete store.licenseInstallationId;
    await runInContext("ensureLicensingIdentity()", context);
    expect(store.licenseInstallationId).toBeString();
    expect(store.trialStartedAt).toBeUndefined();
    const result = await status();
    expect(result).toMatchObject({ hasAccess: true, trialActive: true, trialStarted: false, trialEndsAt: null });
  });

  test("starts the first time subtitles load, and only then", async () => {
    const { store, status, load } = fixture();
    const before = Date.now();
    expect((await load()).loaded).toBe(true);
    expect(store.trialStartedAt).toBeGreaterThanOrEqual(before);
    const started = store.trialStartedAt;
    await load();
    expect(store.trialStartedAt).toBe(started);
    expect(await status()).toMatchObject({ hasAccess: true, trialStarted: true, trialEndsAt: started + 7 * DAY });
  });

  test("does not start when a video has no subtitles", async () => {
    const { store, load } = fixture({}, []);
    expect((await load()).loaded).toBe(false);
    expect(store.trialStartedAt).toBeUndefined();
  });

  test("keeps an existing start date and ends seven days after it", async () => {
    const running = fixture({ trialStartedAt: Date.now() - 6 * DAY });
    await running.load();
    expect(await running.status()).toMatchObject({ hasAccess: true, trialActive: true });

    const ended = fixture({ trialStartedAt: Date.now() - 7 * DAY });
    expect(await ended.status()).toMatchObject({ hasAccess: false, trialActive: false, trialStarted: true });
  });
});

describe("trial length agrees everywhere it is enforced", () => {
  test("extension, explain function and database all use seven days", async () => {
    const { TRIAL_DURATION_MS } = await import("../supabase/functions/explain-subtitle/explanation.ts");
    expect(TRIAL_DURATION_MS).toBe(7 * DAY);
    const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
      .filter((name) => name.endsWith(".sql")).sort();
    const latest = migrations.map((name) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"))
      .filter((sql) => sql.includes("consume_ai_trial_request")).at(-1);
    expect(latest).toContain("interval '7 days'");
  });
});
