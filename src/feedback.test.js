import { describe, expect, test } from "bun:test";
import { getFeedbackUrl } from "./data/feedback.ts";
import {
  ASK_AGAIN_AFTER_MS,
  loadReviewPrompt,
  nextReviewPromptState,
  shouldAskForReview,
} from "./data/review-prompt.ts";

describe("feedback link", () => {
  test("stays hidden until a channel is set", () => {
    expect(getFeedbackUrl("2.0", "")).toBe("");
  });

  test("email names the version in the subject", () => {
    expect(getFeedbackUrl("2.0", "mailto:hello@example.com"))
      .toBe("mailto:hello@example.com?subject=Lingon%202.0%20feedback");
  });

  test("a Tally form gets the version as a hidden field", () => {
    expect(getFeedbackUrl("2.0", "https://tally.so/r/abc123")).toBe("https://tally.so/r/abc123?version=2.0");
  });
});

describe("review card", () => {
  const hour = 60 * 60;
  const enough = [{ watchedSeconds: hour }, { watchedSeconds: hour / 2 }, { watchedSeconds: hour / 2 }];
  const now = 1_800_000_000_000;

  test("asks after 2 hours watched across 3 days", () => {
    expect(shouldAskForReview(enough, undefined, now)).toBe(true);
  });

  test("waits for enough use", () => {
    expect(shouldAskForReview([{ watchedSeconds: 3 * hour }, { watchedSeconds: 60 }], undefined, now)).toBe(false);
    expect(shouldAskForReview([{ watchedSeconds: 1800 }, { watchedSeconds: 1800 }, { watchedSeconds: 1800 }, { watchedSeconds: 0 }], undefined, now)).toBe(false);
  });

  test("never asks again after a review or feedback", () => {
    for (const choice of ["review", "feedback"]) {
      expect(shouldAskForReview(enough, nextReviewPromptState(choice, undefined, now), now + 2 * ASK_AGAIN_AFTER_MS)).toBe(false);
    }
  });

  test("Not now asks once more after 60 days, then never", () => {
    const first = nextReviewPromptState("later", undefined, now);
    expect(shouldAskForReview(enough, first, now + ASK_AGAIN_AFTER_MS - 1)).toBe(false);
    expect(shouldAskForReview(enough, first, now + ASK_AGAIN_AFTER_MS)).toBe(true);
    const second = nextReviewPromptState("later", first, now + ASK_AGAIN_AFTER_MS);
    expect(shouldAskForReview(enough, second, now + 10 * ASK_AGAIN_AFTER_MS)).toBe(false);
  });

  test("reads the local watch statistics", async () => {
    const storage = {
      get: async () => ({
        "analytics:day:2026-12-01": { watchedSeconds: hour },
        "analytics:day:2026-12-02": { watchedSeconds: hour / 2 },
        "analytics:day:2026-12-03": { watchedSeconds: hour / 2 },
        "analytics:video:x": { watchedSeconds: 99 * hour },
      }),
    };
    expect((await loadReviewPrompt(storage, now)).show).toBe(true);
  });
});
