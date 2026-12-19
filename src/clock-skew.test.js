import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { retryOnClockSkew } from "../supabase/functions/_shared/clock-skew.ts";

// Seen in production on 2026-12-19: the first database request after an edge
// function starts is rejected as "JWT issued at future"; a second later it works.
const skewed = () => new Response(JSON.stringify({ code: "PGRST303", message: "JWT issued at future" }), { status: 401 });
const ok = () => new Response("[]", { status: 200 });

describe("retryOnClockSkew", () => {
  test("retries a clock-skew rejection until the database accepts", async () => {
    const seen = [];
    const fetch = retryOnClockSkew(async (url, init) => { seen.push([url, init?.body]); return seen.length < 3 ? skewed() : ok(); }, 0);
    const response = await fetch("https://db.example/rest/v1/usage_days", { method: "POST", body: "{\"day\":\"2026-12-19\"}" });
    expect(response.status).toBe(200);
    expect(seen).toEqual(Array(3).fill(["https://db.example/rest/v1/usage_days", "{\"day\":\"2026-12-19\"}"]));
  });

  test("gives up after four tries and returns the rejection", async () => {
    let calls = 0;
    const response = await retryOnClockSkew(async () => { calls += 1; return skewed(); }, 0)("https://db.example");
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe("PGRST303");
    expect(calls).toBe(4);
  });

  test("passes other errors straight through", async () => {
    let calls = 0;
    const denied = () => new Response(JSON.stringify({ code: "42501", message: "permission denied" }), { status: 401 });
    const response = await retryOnClockSkew(async () => { calls += 1; return denied(); }, 0)("https://db.example");
    expect(response.status).toBe(401);
    expect(calls).toBe(1);
  });

  test("every function's database client uses it", () => {
    const licenses = readFileSync(new URL("../supabase/functions/_shared/licenses.ts", import.meta.url), "utf8");
    expect(licenses).toContain("global: { fetch: retryOnClockSkew() }");
  });
});
