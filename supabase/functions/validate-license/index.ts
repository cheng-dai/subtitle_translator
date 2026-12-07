import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, sha256 } from "../_shared/licenses.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  try {
    const body = await request.json();
    const licenseKey = typeof body.licenseKey === "string"
      ? body.licenseKey.trim().toUpperCase()
      : "";
    const installationId = typeof body.installationId === "string"
      ? body.installationId.trim()
      : "";
    if (!/^LINGON-(?:[A-F0-9]{4}-){4}[A-F0-9]{4}$/.test(licenseKey) ||
      installationId.length < 16 || installationId.length > 200) {
      return jsonResponse({ valid: false, error: "Invalid license" }, 400);
    }

    const admin = getAdminClient();
    const licenseHash = await sha256(licenseKey);
    const installationHash = await sha256(installationId);
    const { data: license, error: licenseError } = await admin
      .from("licenses")
      .select("id,status,max_activations")
      .eq("license_key_hash", licenseHash)
      .maybeSingle();
    if (licenseError) throw licenseError;
    if (!license || license.status !== "active") {
      return jsonResponse({ valid: false, error: "License is not active" }, 403);
    }

    const { data: existing, error: existingError } = await admin
      .from("license_activations")
      .select("id")
      .eq("license_id", license.id)
      .eq("installation_hash", installationHash)
      .maybeSingle();
    if (existingError) throw existingError;

    if (existing) {
      const { error } = await admin.from("license_activations")
        .update({ last_validated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) throw error;
    } else {
      const { count, error: countError } = await admin
        .from("license_activations")
        .select("id", { count: "exact", head: true })
        .eq("license_id", license.id);
      if (countError) throw countError;
      if ((count ?? 0) >= license.max_activations) {
        return jsonResponse({ valid: false, error: "Activation limit reached" }, 403);
      }
      const { error } = await admin.from("license_activations").insert({
        license_id: license.id,
        installation_hash: installationHash,
      });
      if (error) throw error;
    }

    return jsonResponse({ valid: true });
  } catch (error) {
    console.error("License validation failed", error);
    return jsonResponse({ valid: false, error: "Unable to validate license" }, 500);
  }
});
