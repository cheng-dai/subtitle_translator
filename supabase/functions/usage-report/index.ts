import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, sha256 } from "../_shared/licenses.ts";
import { usageHashInput } from "../_shared/usage-hash.ts";
import { parseUsageReport } from "./report.ts";

// A report is a few hundred bytes; anything bigger is not from Lingon.
const MAX_BODY_BYTES = 2048;

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  let report;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return jsonResponse({ error: "Report too large" }, 413);
    report = parseUsageReport(JSON.parse(text));
  } catch {
    return jsonResponse({ error: "Invalid usage report" }, 400);
  }

  try {
    const { error } = await getAdminClient().from("usage_days").upsert({
      installation_hash: await sha256(usageHashInput(report.installationId)),
      day: report.day,
      version: report.version,
      access: report.access,
      sites: report.sites,
      locked_video: report.lockedVideo,
      popup_opened: report.popupOpened,
      clicked_buy: report.clickedBuy,
      received_at: new Date().toISOString(),
    }, { onConflict: "installation_hash,day" });
    if (error) throw error;
    return new Response(null, { status: 204, headers: corsHeaders });
  } catch (error) {
    console.error("Unable to store usage report", error);
    return jsonResponse({ error: "Unable to store report" }, 500);
  }
});
