export interface LicenseStatus {
  hasAccess: boolean;
  licensed: boolean;
  trialActive: boolean;
  trialStarted: boolean;
  trialEndsAt: number | null;
  validationError?: string | null;
}

// Which trial message the popup shows. The last day gets its own stage: it is
// the one moment the trial card moves to the top and asks plainly.
export type TrialStage = "licensed" | "ended" | "not-started" | "running" | "last-day";

const DAY = 24 * 60 * 60 * 1000;

export function getTrialStage(status: LicenseStatus, now = Date.now()): TrialStage {
  if (status.licensed) return "licensed";
  if (!status.hasAccess) return "ended";
  if (!status.trialStarted || status.trialEndsAt == null) return "not-started";
  return status.trialEndsAt - now <= DAY ? "last-day" : "running";
}

export function trialDaysLeft(trialEndsAt: number, now = Date.now()): string {
  return `${Math.ceil((trialEndsAt - now) / DAY)} days left`;
}

export function trialEndDay(trialEndsAt: number, now = Date.now()): "today" | "tomorrow" {
  return new Date(trialEndsAt).toDateString() === new Date(now).toDateString() ? "today" : "tomorrow";
}

// A failed license check isn't a "no": leave the buyer's subtitle setting
// alone so it isn't silently off once the check works again.
export function shouldTurnOffSubtitles(status: LicenseStatus): boolean {
  return !status.hasAccess && !status.validationError;
}
