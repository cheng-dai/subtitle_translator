import Stripe from "npm:stripe@^22";
import { getAdminClient, provisionLicense } from "../_shared/licenses.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);
const cryptoProvider = Stripe.createSubtleCryptoProvider();

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    const signature = request.headers.get("Stripe-Signature");
    if (!signature) return new Response("Missing Stripe signature", { status: 400 });
    const event = await stripe.webhooks.constructEventAsync(
      await request.text(),
      signature,
      Deno.env.get("STRIPE_WEBHOOK_SECRET")!,
      undefined,
      cryptoProvider,
    );

    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      if (session.payment_status === "paid" && session.customer_details?.email) {
        await provisionLicense({
          checkoutSessionId: session.id,
          paymentIntentId: typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null,
          customerEmail: session.customer_details.email,
        });
      }
    } else if (event.type === "charge.refunded") {
      const charge = event.data.object;
      const paymentIntentId = typeof charge.payment_intent === "string"
        ? charge.payment_intent
        : charge.payment_intent?.id;
      if (paymentIntentId) {
        const { error } = await getAdminClient()
          .from("licenses")
          .update({ status: "refunded" })
          .eq("stripe_payment_intent_id", paymentIntentId);
        if (error) throw error;
      }
    }

    return new Response("ok");
  } catch (error) {
    console.error("Stripe webhook failed", error);
    return new Response("Invalid webhook", { status: 400 });
  }
});
