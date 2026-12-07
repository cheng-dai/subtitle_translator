import Stripe from "npm:stripe@^22";
import { provisionLicense } from "../_shared/licenses.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

function receipt(content: string, status = 200): Response {
  return new Response(content, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

Deno.serve(async (request) => {
  const url = new URL(request.url);
  if (url.searchParams.get("cancelled") === "true") {
    return receipt("Purchase cancelled\n\nYou have not been charged. You can close this tab and return to Lingon.");
  }

  const sessionId = url.searchParams.get("session_id");
  if (!sessionId?.startsWith("cs_")) {
    return receipt("Invalid purchase link\n\nThis checkout link is invalid.", 400);
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== "paid") {
      return receipt("Payment processing\n\nYour payment has not completed yet. Refresh this page in a moment.", 202);
    }
    const email = session.customer_details?.email;
    if (!email) throw new Error("Checkout session has no customer email");

    const licenseKey = await provisionLicense({
      checkoutSessionId: session.id,
      paymentIntentId: typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id ?? null,
      customerEmail: email,
    });
    return receipt(`LINGON IS UNLOCKED

Copy this license key and paste it into the Lingon extension:

${licenseKey}

Keep this key with your Stripe receipt so you can restore Lingon later.
You can now close this tab and return to Lingon.`);
  } catch (error) {
    console.error("Unable to complete purchase", error);
    return receipt("We couldn't retrieve your license\n\nYour payment is safe. Please refresh this page or contact support with your Stripe receipt.", 500);
  }
});
