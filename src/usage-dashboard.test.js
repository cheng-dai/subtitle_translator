import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { passwordMatches, summarizeUsage } from "../supabase/functions/usage-stats/stats.ts";

const row = (hash, day, extra = {}) => ({
  installation_hash: hash, day, access: "trial", sites: [], locked_video: false, popup_opened: false, clicked_buy: false, ...extra,
});

describe("summarizeUsage", () => {
  test("gives every day in the window, oldest first, empty days as zero", () => {
    const { daily } = summarizeUsage([], [], "2026-12-19", 3);
    expect(daily.map((d) => d.day)).toEqual(["2026-12-17", "2026-12-18", "2026-12-19"]);
    expect(daily[0]).toEqual({ day: "2026-12-17", installations: 0, svt: 0, urplay: 0, youtube: 0, noSite: 0,
      paid: 0, trial: 0, ended: 0, notStarted: 0, lockedVideo: 0, clickedBuy: 0 });
  });

  test("counts installations per day by site, access and flags", () => {
    const { daily } = summarizeUsage([
      row("a", "2026-12-19", { sites: ["svt", "youtube"] }),
      row("b", "2026-12-19", { sites: ["youtube"], access: "ended", locked_video: true }),
      row("c", "2026-12-19", { access: "paid", sites: ["urplay"], clicked_buy: true }),
      row("d", "2026-12-19", { access: "not_started", popup_opened: true }),
      row("e", "2026-12-01", { sites: ["svt"] }),
    ], [], "2026-12-19", 2);
    expect(daily[1]).toEqual({ day: "2026-12-19", installations: 4, svt: 1, urplay: 1, youtube: 2, noSite: 1,
      paid: 1, trial: 1, ended: 1, notStarted: 1, lockedVideo: 1, clickedBuy: 1 });
  });

  test("last 7 days counts each installation once, by its latest state", () => {
    const { last7 } = summarizeUsage([
      row("a", "2026-12-14", { access: "trial" }),
      row("a", "2026-12-18", { access: "paid" }),
      row("b", "2026-12-19", { access: "ended" }),
      row("c", "2026-12-12", { access: "trial" }),
    ], [], "2026-12-19");
    expect(last7).toEqual({ installations: 2, paid: 1, trial: 0, ended: 1, notStarted: 0 });
  });

  test("the funnel counts installations that reached each step", () => {
    const path = (steps) => ({ first_trial: null, first_ended: null, first_locked_video: null, first_clicked_buy: null, first_paid: null, ...steps });
    const { funnel } = summarizeUsage([], [
      path({ first_trial: "2026-12-01", first_ended: "2026-12-08", first_locked_video: "2026-12-09", first_clicked_buy: "2026-12-09", first_paid: "2026-12-09" }),
      path({ first_trial: "2026-12-10", first_ended: "2026-12-17" }),
      path({}),
    ], "2026-12-19");
    expect(funnel).toEqual({ installations: 3, tried: 2, trialEnded: 2, cameBackLocked: 1, clickedBuy: 1, paid: 1 });
  });

  test("never passes an installation hash on", () => {
    const summary = summarizeUsage([row("secret-hash", "2026-12-19", { sites: ["svt"] })],
      [{ installation_hash: "secret-hash", first_trial: "2026-12-19" }], "2026-12-19");
    expect(JSON.stringify(summary)).not.toContain("secret-hash");
  });
});

describe("passwordMatches", () => {
  test("needs the configured password as a bearer token", () => {
    expect(passwordMatches("Bearer correct-horse-battery", "correct-horse-battery")).toBe(true);
    expect(passwordMatches("Bearer wrong-horse-battery", "correct-horse-battery")).toBe(false);
    expect(passwordMatches("correct-horse-battery", "correct-horse-battery")).toBe(false);
    expect(passwordMatches(null, "correct-horse-battery")).toBe(false);
  });

  test("refuses everyone when no password is configured", () => {
    expect(passwordMatches("Bearer ", "")).toBe(false);
    expect(passwordMatches("Bearer undefined", undefined)).toBe(false);
  });
});

describe("the usage-stats function", () => {
  const source = readFileSync(new URL("../supabase/functions/usage-stats/index.ts", import.meta.url), "utf8");
  const config = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");

  test("answers only the owner's site and local development", () => {
    for (const origin of ["https://www.cheng.build", "https://cheng.build", "https://chengdai.dev", "https://www.chengdai.dev"]) {
      expect(source).toContain(`"${origin}"`);
    }
    expect(source).not.toContain('"*"');
  });

  test("checks the password before reading anything", () => {
    expect(source.indexOf("passwordMatches(")).toBeLessThan(source.indexOf(".from("));
  });

  test("is reachable without a Supabase login", () => {
    expect(config).toMatch(/\[functions\.usage-stats\]\s*\nverify_jwt = false/);
  });
});
