import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { shouldTurnOffSubtitles } from "./data/trial.ts";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};
const DAY = 24 * 60 * 60 * 1000;
const KEY = "LINGON-AAAA-BBBB-CCCC-DDDD-EEEE";

// A buyer whose trial ended long ago, so access depends on the license alone.
function fixture(response, stored = {}) {
  const store = {
    licenseInstallationId: "installation-12345678",
    trialStartedAt: Date.now() - 60 * DAY,
    licenseKey: KEY,
    ...stored,
  };
  const requests = [];
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, crypto,
    fetch: async (url) => {
      requests.push(url);
      if (response === "offline") throw new TypeError("Failed to fetch");
      return new Response(response.body, { status: response.status });
    },
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        session: { get: async () => ({}), set: async () => {} },
        local: {
          get: async (keys) => Object.fromEntries([keys].flat().map((key) => [key, store[key]])),
          set: async (values) => { Object.assign(store, values); },
          remove: async (keys) => { for (const key of [keys].flat()) delete store[key]; },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  return {
    store, requests,
    status: (force = false) => runInContext(`getLicenseStatus(${force})`, context),
    activate: (key) => runInContext(`activateLicense(${JSON.stringify(key)})`, context),
  };
}

const serverError = { status: 500, body: JSON.stringify({ valid: false, error: "Unable to validate license" }) };
const refunded = { status: 403, body: JSON.stringify({ valid: false, error: "License is not active" }) };
const valid = { status: 200, body: JSON.stringify({ valid: true }) };

describe("license check", () => {
  test("a clear no from the server removes access", async () => {
    const { status, store } = fixture(refunded, { licenseValidatedAt: Date.now() - 8 * DAY });
    const result = await status();
    expect(result.licensed).toBe(false);
    expect(result.hasAccess).toBe(false);
    expect(store.licenseValidatedAt).toBeUndefined();
  });

  test("a successful check is remembered", async () => {
    const { status, store } = fixture(valid, { licenseValidatedAt: Date.now() - 8 * DAY });
    expect((await status()).licensed).toBe(true);
    expect(Date.now() - store.licenseValidatedAt).toBeLessThan(1000);
  });

  test("a server error keeps a buyer checked within 30 days", async () => {
    const checkedAt = Date.now() - 10 * DAY;
    const { status, store } = fixture(serverError, { licenseValidatedAt: checkedAt });
    const result = await status();
    expect(result.licensed).toBe(true);
    expect(result.hasAccess).toBe(true);
    expect(result.validationError).toBeTruthy();
    expect(store.licenseValidatedAt).toBe(checkedAt);
  });

  test("the popup's forced check also survives a server error", async () => {
    const { status } = fixture(serverError, { licenseValidatedAt: Date.now() - 2 * DAY });
    expect((await status(true)).licensed).toBe(true);
  });

  test("an unreadable answer or rate limiting counts as a server error", async () => {
    for (const response of [{ status: 502, body: "<html>Bad gateway</html>" }, { status: 429, body: "{}" }]) {
      const { status } = fixture(response, { licenseValidatedAt: Date.now() - 10 * DAY });
      expect((await status()).licensed).toBe(true);
    }
  });

  test("being offline uses the same 30 days", async () => {
    const { status } = fixture("offline", { licenseValidatedAt: Date.now() - 10 * DAY });
    expect((await status()).licensed).toBe(true);
  });

  test("after 30 days without a successful check, a server error no longer unlocks", async () => {
    const { status, store } = fixture(serverError, { licenseValidatedAt: Date.now() - 31 * DAY });
    const result = await status();
    expect(result.licensed).toBe(false);
    expect(result.validationError).toBeTruthy();
    expect(store.licenseKey).toBe(KEY);
  });

  test("a new key is kept when the server fails while checking it", async () => {
    const { activate, store } = fixture(serverError, { licenseKey: undefined });
    const result = await activate(KEY.toLowerCase());
    expect(result.licensed).toBe(false);
    expect(result.validationError).toBeTruthy();
    expect(store.licenseKey).toBe(KEY);
  });

  test("a new key the server rejects is removed", async () => {
    const { activate, store } = fixture({ status: 403, body: JSON.stringify({ valid: false, error: "License is not active" }) }, { licenseKey: undefined });
    expect((await activate(KEY)).licensed).toBe(false);
    expect(store.licenseKey).toBeUndefined();
  });
});

describe("the popup's subtitle switch", () => {
  const status = (extra) => ({ hasAccess: false, licensed: false, trialActive: false, trialStarted: true, trialEndsAt: 0, ...extra });

  test("turns subtitles off when access is clearly gone", () => {
    expect(shouldTurnOffSubtitles(status({ validationError: null }))).toBe(true);
  });

  test("leaves them alone when the license couldn't be checked", () => {
    expect(shouldTurnOffSubtitles(status({ validationError: "Unable to validate license" }))).toBe(false);
    expect(shouldTurnOffSubtitles(status({ hasAccess: true }))).toBe(false);
  });

  test("a key that couldn't be checked is said to be saved, not wrong", () => {
    const popup = readFileSync(new URL("./popup.tsx", import.meta.url), "utf8");
    expect(popup).toContain("Couldn't check the key just now. Lingon saved it and will try again, or press Activate again in a minute.");
  });

  test("the popup uses it", () => {
    const popup = readFileSync(new URL("./popup.tsx", import.meta.url), "utf8");
    expect(popup).toContain("if (shouldTurnOffSubtitles(status)) await chrome.storage.local.set({ subtitlesEnabled: false });");
  });
});
