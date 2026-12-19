import { getAdminClient } from "../_shared/licenses.ts";
import { passwordMatches, summarizeUsage, windowStart } from "./stats.ts";

// The dashboard page lives on the owner's site, served from cheng.build now
// and chengdai.dev once that domain points at it; nothing else may read this.
const ALLOWED_ORIGINS = [
  "https://www.cheng.build",
  "https://cheng.build",
  "https://chengdai.dev",
  "https://www.chengdai.dev",
  "http://localhost:4321",
];
const WINDOW_DAYS = 90;
// PostgREST returns at most 1000 rows per request.
const PAGE_SIZE = 1000;

function headersFor(request: Request): Record<string, string> {
  const origin = request.headers.get("Origin") ?? "";
  return {
    ...(ALLOWED_ORIGINS.includes(origin) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Headers": "authorization",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

Deno.serve(async (request) => {
  const headers = headersFor(request);
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "GET") return new Response(null, { status: 405, headers });

  if (!passwordMatches(request.headers.get("Authorization"), Deno.env.get("USAGE_DASHBOARD_PASSWORD"))) {
    return new Response(JSON.stringify({ error: "Wrong password" }), { status: 401, headers: { ...headers, "Content-Type": "application/json" } });
  }

  try {
    const client = getAdminClient();
    const today = new Date().toISOString().slice(0, 10);
    const [rows, paths] = await Promise.all([
      fetchAll((from, to) => client.from("usage_days")
        .select("installation_hash, day, access, sites, locked_video, popup_opened, clicked_buy")
        .gte("day", windowStart(today, WINDOW_DAYS)).order("day").order("installation_hash").range(from, to)),
      fetchAll((from, to) => client.from("usage_access_path")
        .select("installation_hash, first_trial, first_ended, first_locked_video, first_clicked_buy, first_paid")
        .order("installation_hash").range(from, to)),
    ]);
    return new Response(JSON.stringify(summarizeUsage(rows, paths, today, WINDOW_DAYS)), {
      headers: { ...headers, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Unable to read usage stats", error);
    return new Response(JSON.stringify({ error: "Unable to read usage stats" }), { status: 500, headers: { ...headers, "Content-Type": "application/json" } });
  }
});
