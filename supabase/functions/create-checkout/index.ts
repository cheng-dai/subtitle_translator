import Stripe from "npm:stripe@^22";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getCurrentPrice } from "../_shared/offer.ts";
import { sha256 } from "../_shared/licenses.ts";
import { checkoutMetadata } from "./metadata.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const body = await request.json().catch(() => undefined);
    const metadata = await checkoutMetadata(body, sha256);
    const price = await getCurrentPrice(stripe);
    const successUrl = `${supabaseUrl}/functions/v1/checkout-success?session_id={CHECKOUT_SESSION_ID}`;
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [{ price: price.id, quantity: 1 }],
      customer_creation: "always",
      success_url: successUrl,
      cancel_url: `${successUrl}&cancelled=true`,
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      metadata,
      payment_intent_data: { metadata },
    });

    return jsonResponse({ url: session.url });
  } catch (error) {
    console.error("Unable to create Checkout session", error);
    return jsonResponse({ error: "Unable to start checkout" }, 500);
  }
});
