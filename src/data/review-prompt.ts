// The one-time "Enjoying Lingon?" card in the popup. It asks only people who
// have really used Lingon, shows the review and feedback options to everyone
// alike (no review gating), and never rewards a rating (store policy).

export const REVIEW_URL =
  "https://chromewebstore.google.com/detail/subtitle-translate-svt-pl/nbdjcajgdikaielcldjkobcajaehllee/reviews";

export const REVIEW_PROMPT_KEY = "reviewPrompt";
const DAY_PREFIX = "analytics:day:";

export const MIN_WATCHED_SECONDS = 2 * 60 * 60;
export const MIN_ACTIVE_DAYS = 3;
export const ASK_AGAIN_AFTER_MS = 60 * 24 * 60 * 60 * 1000;

export interface ReviewPromptState {
  // "done": chose review or feedback; "later": chose Not now.
  status: "done" | "later";
  dismissCount: number;
  at: number;
}

interface DayRecord {
  watchedSeconds?: unknown;
}

export function shouldAskForReview(
  days: DayRecord[],
  state: ReviewPromptState | undefined,
  now: number,
): boolean {
  if (state?.status === "done") return false;
  if (state?.status === "later") {
    // One more ask after 60 days, then never again.
    if (state.dismissCount >= 2 || now - state.at < ASK_AGAIN_AFTER_MS) return false;
  }
  const watched = days.map((day) => Number(day.watchedSeconds) || 0).filter((seconds) => seconds > 0);
  const total = watched.reduce((sum, seconds) => sum + seconds, 0);
  return total >= MIN_WATCHED_SECONDS && watched.length >= MIN_ACTIVE_DAYS;
}

export function nextReviewPromptState(
  choice: "review" | "feedback" | "later",
  state: ReviewPromptState | undefined,
  now: number,
): ReviewPromptState {
  const dismissCount = (state?.dismissCount ?? 0) + (choice === "later" ? 1 : 0);
  return { status: choice === "later" ? "later" : "done", dismissCount, at: now };
}

// Uses the local watch statistics; with tracking off there are none, so the
// card never appears.
export async function loadReviewPrompt(
  storage: chrome.storage.StorageArea,
  now: number = Date.now(),
): Promise<{ show: boolean; state: ReviewPromptState | undefined }> {
  const stored = await storage.get(null);
  const days = Object.entries(stored)
    .filter(([key]) => key.startsWith(DAY_PREFIX))
    .map(([, value]) => value as DayRecord);
  const state = stored[REVIEW_PROMPT_KEY] as ReviewPromptState | undefined;
  return { show: shouldAskForReview(days, state, now), state };
}
