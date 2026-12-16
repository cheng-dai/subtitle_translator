import { beforeAll, describe, expect, test } from "bun:test";

let getCurrentPrice;
beforeAll(async () => {
  globalThis.Deno = { env: { get: (name) => (name === "STRIPE_PRICE_ID" ? "price_configured" : undefined) } };
  ({ getCurrentPrice } = await import("../supabase/functions/_shared/offer.ts"));
});

const price = (id, extra = {}) => ({ id, active: true, type: "one_time", unit_amount: 9900, currency: "sek", ...extra });

function fakeStripe(configured) {
  const calls = [];
  const stripe = {
    prices: { retrieve: async (id, options) => { calls.push(["prices", id, options]); return configured; } },
    products: { retrieve: async (id) => { calls.push(["products", id]); throw new Error("unexpected"); } },
  };
  return { stripe, calls };
}

// get-offer and create-checkout both run this before answering, so it is one
// request to Stripe instead of three in a row.
describe("current Stripe price", () => {
  test("uses the product's default price, in a single request", async () => {
    const current = price("price_default", { unit_amount: 12900 });
    const { stripe, calls } = fakeStripe(price("price_configured", {
      product: { id: "prod_1", default_price: current },
    }));
    expect(await getCurrentPrice(stripe)).toBe(current);
    expect(calls).toEqual([["prices", "price_configured", { expand: ["product.default_price"] }]]);
  });

  test("falls back to the configured price when the product has no default", async () => {
    const configured = price("price_configured", { product: { id: "prod_1", default_price: null } });
    const { stripe } = fakeStripe(configured);
    expect(await getCurrentPrice(stripe)).toBe(configured);
  });

  test("refuses a price that can't be charged once at a fixed amount", async () => {
    const recurring = price("price_default", { type: "recurring" });
    const { stripe } = fakeStripe(price("price_configured", { product: { id: "prod_1", default_price: recurring } }));
    await expect(getCurrentPrice(stripe)).rejects.toThrow("active fixed one-time price");
  });
});
