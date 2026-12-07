import Stripe from "npm:stripe@^22";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getCurrentPrice } from "../_shared/offer.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const price = await getCurrentPrice(stripe);
    const amount = price.unit_amount;
    if (amount == null) throw new Error("The current price has no fixed amount");

    const currency = price.currency.toUpperCase();
    const displayPrice = new Intl.NumberFormat("sv-SE", {
      style: "currency",
      currency,
      currencyDisplay: "code",
      minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount / 100);

    return jsonResponse({
      amount,
      currency,
      displayPrice,
    });
  } catch (error) {
    console.error("Unable to retrieve Stripe offer", error);
    return jsonResponse({ error: "Unable to load price" }, 500);
  }
});
