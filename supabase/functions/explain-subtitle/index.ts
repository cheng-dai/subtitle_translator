import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import { getAdminClient, sha256 } from "../_shared/licenses.ts";
import { parseInput, createExplanationRequest, extractExplanation, TRIAL_DURATION_MS } from "./explanation.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return jsonResponse({ error: "AI explanations are not configured yet." }, 503);
  let input;
  try {
    // Bound even chunked bodies before parsing or sending anything to OpenAI.
    const reader = request.body?.getReader();
    if (!reader) throw new Error("Missing request body");
    let total = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > 24000) { await reader.cancel(); return jsonResponse({ error: "Subtitle is too long." }, 413); }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    input = parseInput(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return jsonResponse({ error: "Invalid subtitle request. Select a subtitle and try again." }, 400);
  }
  if (Date.now() >= input.trialStartedAt + TRIAL_DURATION_MS) {
    return jsonResponse({ error: "AI explanations are available during the 3-day trial. Your trial has ended." }, 403);
  }
  try {
    const admin = getAdminClient();
    const { data: allowance, error } = await admin.rpc("consume_ai_trial_request", {
      p_installation_hash: await sha256(input.installationId),
      p_trial_started_at: new Date(input.trialStartedAt).toISOString(),
    });
    if (error) throw new Error("Trial allowance unavailable");
    if (allowance === "expired") return jsonResponse({ error: "Your 3-day AI trial has ended." }, 403);
    if (allowance !== "allowed") return jsonResponse({ error: "The daily AI explanation limit has been reached. Please try again tomorrow." }, 429);
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(createExplanationRequest(input, Deno.env.get("OPENAI_EXPLANATION_MODEL"))),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      // Never return provider payloads, keys, or subtitle text in errors/logs.
      console.error("Explanation provider status", response.status);
      return jsonResponse({ error: "AI explanations are temporarily unavailable. Please try again later." }, 503);
    }
    const explanation = extractExplanation(await response.json());
    if (!explanation) throw new Error("Empty or incomplete explanation");
    return jsonResponse({ explanation });
  } catch {
    return jsonResponse({ error: "Couldn’t finish the explanation. Please try again." }, 503);
  }
});
