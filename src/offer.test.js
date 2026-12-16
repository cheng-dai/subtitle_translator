import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const backgroundSource = readFileSync(new URL("./background.js", import.meta.url), "utf8")
  .replace(/^import .*;\n/, "");
const noop = () => {};

function fixture(responses) {
  const store = {};
  const context = createContext({
    console: { log: noop, warn: noop, error: noop }, URL, crypto,
    fetch: async () => {
      const next = responses.shift();
      return { ok: next.ok, json: async () => next.body };
    },
    chrome: {
      permissions: { onAdded: { addListener: noop }, onRemoved: { addListener: noop } },
      runtime: { onMessage: { addListener: noop }, onInstalled: { addListener: noop } },
      tabs: { onRemoved: { addListener: noop }, onUpdated: { addListener: noop } },
      storage: {
        session: { set: async () => {} },
        local: { get: async () => ({}), set: async (values) => { Object.assign(store, values); } },
      },
    },
  });
  runInContext(backgroundSource, context);
  return { store, getOffer: () => runInContext("getOffer()", context) };
}

// The popup must never show a different price than checkout charges.
describe("price shown on the Buy button", () => {
  test("is fetched fresh every time, never remembered", async () => {
    const { store, getOffer } = fixture([
      { ok: true, body: { displayPrice: "99 SEK" } },
      { ok: true, body: { displayPrice: "129 SEK" } },
    ]);
    expect((await getOffer()).displayPrice).toBe("99 SEK");
    expect((await getOffer()).displayPrice).toBe("129 SEK");
    expect(store).toEqual({});
  });

  test("a failed lookup is an error, so the button shows no price", async () => {
    const { getOffer } = fixture([{ ok: false, body: { error: "x" } }]);
    await expect(getOffer()).rejects.toThrow("Unable to load price");
  });
});
