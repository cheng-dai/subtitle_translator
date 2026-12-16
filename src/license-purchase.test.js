import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};
const API = "https://tuhpfbwxxwwvzctmvxuc.supabase.co/functions/v1";
const SUCCESS = `${API}/checkout-success?session_id=cs_live_abc`;
const KEY = "LINGON-AAAA-BBBB-CCCC-DDDD-EEEE";

function fixture({ responses = [], licensed = false, tabUrl = SUCCESS } = {}) {
  const store = {};
  const fetched = [];
  const activated = [];
  const updatedTabs = [];
  let onUpdated;
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, URLSearchParams,
    setTimeout: (callback) => callback(),
    fetch: async (url) => {
      fetched.push(url);
      const next = responses.shift() ?? { status: 500, body: "" };
      return { status: next.status, ok: next.status >= 200 && next.status < 300, text: async () => next.body };
    },
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: {
        onMessage: { addListener: noop }, onInstalled: { addListener: noop },
        getURL: (path) => `chrome-extension://lingon/${path}`,
      },
      tabs: {
        onRemoved: { addListener: noop }, onUpdated: { addListener: (listener) => { onUpdated = listener; } },
        get: async (id) => ({ id, url: tabUrl }),
        update: async (id, props) => { updatedTabs.push([id, props]); },
      },
      storage: {
        session: { set: async () => {} },
        local: {
          get: async (key) => ({ [key]: store[key] }),
          set: async (values) => { Object.assign(store, values); },
        },
      },
    },
  });
  runInContext(backgroundSource, context);
  context.fakeLicensed = licensed;
  context.activated = activated;
  runInContext(`
    getLicenseStatus = async () => ({ licensed: fakeLicensed });
    activateLicense = async (key) => { activated.push(key); return { licensed: true }; };
  `, context);
  const activate = (url, tabId) => runInContext(`activatePurchaseFromUrl(${JSON.stringify(url)}, ${JSON.stringify(tabId ?? null)})`, context);
  return { context, store, fetched, activated, updatedTabs, activate, onUpdated };
}

describe("automatic license activation after purchase", () => {
  test("only reacts to Lingon's own checkout success page", () => {
    const { context } = fixture();
    const read = (url) => runInContext(`getCheckoutSessionFromUrl(${JSON.stringify(url)})`, context);
    expect(read(SUCCESS)).toBe("cs_live_abc");
    expect(read(`${SUCCESS}&cancelled=true`)).toBeNull();
    expect(read(`${API}/checkout-success?session_id=pi_123`)).toBeNull();
    expect(read("https://evil.example/functions/v1/checkout-success?session_id=cs_live_abc")).toBeNull();
    expect(read(`${API}/checkout-success-not?session_id=cs_live_abc`)).toBeNull();
    expect(read("not a url")).toBeNull();
  });

  test("activates the key from the success page, once", async () => {
    const { activate, activated, fetched, store } = fixture({ responses: [{ status: 200, body: JSON.stringify({ licenseKey: KEY }) }] });
    expect((await activate(SUCCESS)).licensed).toBe(true);
    expect(fetched).toEqual([`${SUCCESS}&format=json`]);
    expect(activated).toEqual([KEY]);
    expect(store.licensePurchaseSession).toBe("cs_live_abc");
    expect(await activate(SUCCESS)).toBeNull();
    expect(fetched.length).toBe(1);
  });

  test("waits while Stripe is still processing the payment", async () => {
    const { activate, activated } = fixture({ responses: [{ status: 202, body: "{}" }, { status: 202, body: "{}" }, { status: 200, body: JSON.stringify({ licenseKey: KEY }) }] });
    await activate(SUCCESS);
    expect(activated).toEqual([KEY]);
  });

  test("reads the key from the older plain-text page", async () => {
    const { activate, activated } = fixture({ responses: [{ status: 200, body: `LINGON IS UNLOCKED\n\n${KEY}\n` }] });
    await activate(SUCCESS);
    expect(activated).toEqual([KEY]);
  });

  test("leaves a working license alone, and ignores cancelled or failed checkouts", async () => {
    const licensed = fixture({ licensed: true, responses: [{ status: 200, body: KEY }] });
    expect(await licensed.activate(SUCCESS)).toBeNull();
    expect(licensed.fetched).toEqual([]);

    const cancelled = fixture();
    expect(await cancelled.activate(`${SUCCESS}&cancelled=true`)).toBeNull();
    expect(cancelled.fetched).toEqual([]);

    const failed = fixture({ responses: [{ status: 500, body: "We couldn't retrieve your license" }] });
    expect(await failed.activate(SUCCESS)).toBeNull();
    expect(failed.activated).toEqual([]);
  });

  test("after unlocking, shows Lingon's thank-you page in that tab", async () => {
    const { activate, updatedTabs } = fixture({ responses: [{ status: 200, body: JSON.stringify({ licenseKey: KEY }) }] });
    await activate(SUCCESS, 7);
    expect(updatedTabs).toEqual([[7, { url: "chrome-extension://lingon/purchased.html" }]]);
  });

  test("leaves the tab alone if the buyer already moved on, or unlocking failed", async () => {
    const movedOn = fixture({ tabUrl: "https://www.svtplay.se/", responses: [{ status: 200, body: JSON.stringify({ licenseKey: KEY }) }] });
    await movedOn.activate(SUCCESS, 7);
    expect(movedOn.activated).toEqual([KEY]);
    expect(movedOn.updatedTabs).toEqual([]);

    const failed = fixture({ responses: [{ status: 500, body: "" }] });
    await failed.activate(SUCCESS, 7);
    expect(failed.updatedTabs).toEqual([]);
  });

  test("the tab listener passes the success page on", async () => {
    const { onUpdated, fetched } = fixture({ responses: [{ status: 200, body: KEY }] });
    onUpdated(7, { status: "complete" }, { url: SUCCESS });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetched).toEqual([`${SUCCESS}&format=json`]);
  });
});
