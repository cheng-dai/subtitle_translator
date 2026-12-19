import { createClient } from "npm:@supabase/supabase-js@2";
import { retryOnClockSkew } from "./clock-skew.ts";

const encoder = new TextEncoder();

export function getAdminClient() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false }, global: { fetch: retryOnClockSkew() } },
  );
}

export async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function licenseKeyForCheckout(
  checkoutSessionId: string,
): Promise<string> {
  const secret = Deno.env.get("LICENSE_SIGNING_SECRET");
  if (!secret) throw new Error("LICENSE_SIGNING_SECRET is not configured");

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    cryptoKey,
    encoder.encode(checkoutSessionId),
  );
  const compact = Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 20)
    .toUpperCase();
  return `LINGON-${compact.match(/.{1,4}/g)!.join("-")}`;
}

export async function provisionLicense(input: {
  checkoutSessionId: string;
  paymentIntentId: string | null;
  customerEmail: string;
}): Promise<string> {
  const licenseKey = await licenseKeyForCheckout(input.checkoutSessionId);
  const licenseKeyHash = await sha256(licenseKey);
  const admin = getAdminClient();
  const { error } = await admin.from("licenses").upsert(
    {
      license_key_hash: licenseKeyHash,
      license_key_hint: licenseKey.slice(-4),
      customer_email: input.customerEmail.trim().toLowerCase(),
      stripe_checkout_session_id: input.checkoutSessionId,
      stripe_payment_intent_id: input.paymentIntentId,
      status: "active",
    },
    { onConflict: "stripe_checkout_session_id", ignoreDuplicates: true },
  );
  if (error) throw error;
  return licenseKey;
}
