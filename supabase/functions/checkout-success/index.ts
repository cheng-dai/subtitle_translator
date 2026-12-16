import Stripe from "npm:stripe@^22";
import { jsonResponse } from "../_shared/cors.ts";
import { provisionLicense } from "../_shared/licenses.ts";
import { unlockedPage } from "../_shared/success-page.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

// The extension fetches this page with format=json to activate the license by
// itself; people see the plain-text version.
function wantsJson(url: URL): boolean {
  return url.searchParams.get("format") === "json";
}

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
      if (wantsJson(url)) return jsonResponse({ status: "processing" }, 202);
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
    if (wantsJson(url)) return jsonResponse({ licenseKey });
    return receipt(unlockedPage(licenseKey));
  } catch (error) {
    console.error("Unable to complete purchase", error);
    return receipt("We couldn't retrieve your license\n\nYour payment is safe. Please refresh this page or contact support with your Stripe receipt.", 500);
  }
});
