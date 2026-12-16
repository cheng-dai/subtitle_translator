import { describe, expect, test } from "bun:test";
import { getTrialStage, trialDaysLeft, trialEndDay } from "./data/trial.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = new Date(2026, 11, 16, 14, 0).getTime(); // 16 Dec, 14:00 local
const status = (overrides) => ({ hasAccess: true, licensed: false, trialActive: true, trialStarted: true, trialEndsAt: now + 5 * DAY, ...overrides });

describe("trial stage shown in the popup", () => {
  test("licensed, ended and not started", () => {
    expect(getTrialStage(status({ licensed: true, trialActive: false }), now)).toBe("licensed");
    expect(getTrialStage(status({ hasAccess: false, trialActive: false, trialEndsAt: now - DAY }), now)).toBe("ended");
    expect(getTrialStage(status({ trialStarted: false, trialEndsAt: null }), now)).toBe("not-started");
  });

  test("the last 24 hours are the last day; before that the trial is running", () => {
    expect(getTrialStage(status({ trialEndsAt: now + DAY + HOUR }), now)).toBe("running");
    expect(getTrialStage(status({ trialEndsAt: now + DAY }), now)).toBe("last-day");
    expect(getTrialStage(status({ trialEndsAt: now + 20 * 60 * 1000 }), now)).toBe("last-day");
  });

  test("days left are whole days, so a running trial never says 1 day", () => {
    expect(trialDaysLeft(now + 5 * DAY, now)).toBe("5 days left");
    expect(trialDaysLeft(now + DAY + HOUR, now)).toBe("2 days left");
  });

  test("the last day says whether it ends today or tomorrow", () => {
    expect(trialEndDay(new Date(2026, 11, 16, 23, 0).getTime(), now)).toBe("today");
    expect(trialEndDay(new Date(2026, 11, 17, 9, 0).getTime(), now)).toBe("tomorrow");
  });
});
