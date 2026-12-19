import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseUsageReport } from "../supabase/functions/usage-report/report.ts";
import { checkoutMetadata } from "../supabase/functions/create-checkout/metadata.ts";
import { usageHashInput } from "../supabase/functions/_shared/usage-hash.ts";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const valid = {
  installationId: "installation-12345678", day: "2026-12-18", version: "2.1",
  access: "trial", sites: ["svt", "youtube"], lockedVideo: false, popupOpened: true, clickedBuy: false,
};
const parse = (changes) => () => parseUsageReport({ ...valid, ...changes }, NOW);

describe("usage reports", () => {
  test("a valid report is accepted as sent", () => {
    expect(parseUsageReport(valid, NOW)).toEqual(valid);
  });

  test("an empty day (popup only) is accepted", () => {
    expect(parseUsageReport({ ...valid, sites: [] }, NOW).sites).toEqual([]);
  });

  test("days count in UTC: today is fine, tomorrow and 31 days ago are not", () => {
    expect(parse({ day: "2026-12-19" })).not.toThrow();
    expect(parse({ day: "2026-11-19" })).not.toThrow();
    expect(parse({ day: "2026-12-20" })).toThrow();
    expect(parse({ day: "2026-11-18" })).toThrow();
    expect(parse({ day: "2026-12-1" })).toThrow();
    expect(parse({ day: "2026-02-30" })).toThrow();
  });

  test("only known sites and access states", () => {
    expect(parse({ sites: ["netflix"] })).toThrow();
    expect(parse({ sites: ["svt", "svt"] })).toThrow();
    expect(parse({ sites: "svt" })).toThrow();
    expect(parse({ access: "free" })).toThrow();
    for (const access of ["not_started", "trial", "ended", "paid"]) expect(parse({ access })).not.toThrow();
  });

  test("installation IDs and versions have a fixed shape", () => {
    expect(parse({ installationId: "short" })).toThrow();
    expect(parse({ installationId: "x".repeat(201) })).toThrow();
    expect(parse({ version: "2.1 beta" })).toThrow();
    expect(parse({ version: "2.0.6.1" })).not.toThrow();
  });

  test("flags must be true or false, and nothing else may be sent", () => {
    expect(parse({ lockedVideo: "yes" })).toThrow();
    expect(parse({ clickedBuy: undefined })).toThrow();
    expect(parse({ url: "https://www.svtplay.se/video/1" })).toThrow();
  });
});

describe("checkout metadata", () => {
  const hash = async (value) => `hash(${value})`;

  test("tags the checkout with the hashed installation", async () => {
    expect(await checkoutMetadata({ installationId: "installation-12345678" }, hash))
      .toEqual({ product: "lingon_lifetime", installation_hash: "hash(lingon-usage:installation-12345678)" });
  });

  test("older versions send no body, and odd IDs are ignored", async () => {
    expect(await checkoutMetadata(undefined, hash)).toEqual({ product: "lingon_lifetime" });
    expect(await checkoutMetadata({ installationId: "short" }, hash)).toEqual({ product: "lingon_lifetime" });
    expect(await checkoutMetadata({ installationId: 42 }, hash)).toEqual({ product: "lingon_lifetime" });
  });

  test("the checkout session and its payment both carry it", () => {
    const source = readFileSync(new URL("../supabase/functions/create-checkout/index.ts", import.meta.url), "utf8");
    expect(source).toContain("metadata,");
    expect(source).toContain("payment_intent_data: { metadata }");
  });
});

describe("the usage table", () => {
  const migration = readFileSync(new URL("../supabase/migrations/20261219000000_usage_days.sql", import.meta.url), "utf8");
  const config = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");

  test("is closed to the public API, views included", () => {
    expect(migration).toContain("alter table public.usage_days enable row level security;");
    expect(migration).toMatch(/revoke all on public\.usage_days, public\.usage_daily_active, public\.usage_access_path\s+from anon, authenticated;/);
    expect(migration.match(/with \(security_invoker = true\)/g)).toHaveLength(2);
  });

  test("the report endpoint needs no user token, like the licensing ones", () => {
    expect(config).toContain("[functions.usage-report]\nverify_jwt = false");
  });
});

describe("usage data cannot be joined to licenses", () => {
  // license_activations stores sha256(installationId) next to the buyer's email;
  // usage data uses a different hash so the two tables don't share a key.
  test("usage is hashed differently from license activations", () => {
    expect(usageHashInput("installation-12345678")).toBe("lingon-usage:installation-12345678");
    const report = readFileSync(new URL("../supabase/functions/usage-report/index.ts", import.meta.url), "utf8");
    expect(report).toContain("sha256(usageHashInput(report.installationId))");
    const licenses = readFileSync(new URL("../supabase/functions/validate-license/index.ts", import.meta.url), "utf8");
    expect(licenses).not.toContain("usageHashInput");
  });
});
