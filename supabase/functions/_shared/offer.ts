import type Stripe from "npm:stripe@^22";

export async function getCurrentPrice(
  stripe: Stripe,
): Promise<Stripe.Price> {
  const configuredPrice = await stripe.prices.retrieve(
    Deno.env.get("STRIPE_PRICE_ID")!,
  );
  const productId = typeof configuredPrice.product === "string"
    ? configuredPrice.product
    : configuredPrice.product.id;
  const product = await stripe.products.retrieve(productId);
  const defaultPriceId = typeof product.default_price === "string"
    ? product.default_price
    : product.default_price?.id;
  const price = defaultPriceId
    ? await stripe.prices.retrieve(defaultPriceId)
    : configuredPrice;

  if (!price.active || price.type !== "one_time" || price.unit_amount == null) {
    throw new Error("The product default must be an active fixed one-time price");
  }
  return price;
}
