import type Stripe from "npm:stripe@^22";

// STRIPE_PRICE_ID only points at the product; the product's default price in
// the Stripe dashboard is what's charged, so the price can change without
// touching secrets. Expanding fetches the price, its product and the default
// price in one request instead of three in a row.
export async function getCurrentPrice(
  stripe: Stripe,
): Promise<Stripe.Price> {
  const configuredPrice = await stripe.prices.retrieve(
    Deno.env.get("STRIPE_PRICE_ID")!,
    { expand: ["product.default_price"] },
  );
  const product = configuredPrice.product;
  const defaultPrice = typeof product === "object" && !product.deleted &&
      typeof product.default_price === "object"
    ? product.default_price
    : null;
  const price = defaultPrice ?? configuredPrice;

  if (!price.active || price.type !== "one_time" || price.unit_amount == null) {
    throw new Error("The product default must be an active fixed one-time price");
  }
  return price;
}
