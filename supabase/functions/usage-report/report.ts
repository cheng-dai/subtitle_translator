// One summary of an installation's day (docs/specs/2026-12-19-usage-stats.md).
// Only these fields are accepted, so a report can never carry a URL, video or
// subtitle text.
export const USAGE_SITES = ["svt", "urplay", "youtube"] as const;
export const USAGE_ACCESS = ["not_started", "trial", "ended", "paid"] as const;
const FIELDS = ["installationId", "day", "version", "access", "sites", "lockedVideo", "popupOpened", "clickedBuy"];
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_AGE_DAYS = 30;

export interface UsageReport {
  installationId: string;
  day: string;
  version: string;
  access: (typeof USAGE_ACCESS)[number];
  sites: (typeof USAGE_SITES)[number][];
  lockedVideo: boolean;
  popupOpened: boolean;
  clickedBuy: boolean;
}

function invalid(): never {
  throw new Error("Invalid usage report");
}

export function parseUsageReport(body: unknown, now = Date.now()): UsageReport {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid();
  const input = body as Record<string, unknown>;
  const keys = Object.keys(input);
  if (keys.length !== FIELDS.length || !FIELDS.every((field) => keys.includes(field))) invalid();

  const { installationId, day, version, access, sites } = input;
  if (typeof installationId !== "string" || installationId.length < 16 || installationId.length > 200) invalid();
  if (typeof version !== "string" || !/^\d+(\.\d+){0,3}$/.test(version)) invalid();
  if (!USAGE_ACCESS.includes(access as UsageReport["access"])) invalid();
  if (!Array.isArray(sites) || new Set(sites).size !== sites.length
    || !sites.every((site) => USAGE_SITES.includes(site))) invalid();
  for (const flag of ["lockedVideo", "popupOpened", "clickedBuy"]) {
    if (typeof input[flag] !== "boolean") invalid();
  }

  // Days are UTC dates; a real date, not in the future, at most 30 days old.
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) invalid();
  const dayStart = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(dayStart) || new Date(dayStart).toISOString().slice(0, 10) !== day) invalid();
  const todayStart = Date.parse(`${new Date(now).toISOString().slice(0, 10)}T00:00:00Z`);
  if (dayStart > todayStart || dayStart < todayStart - MAX_AGE_DAYS * DAY_MS) invalid();

  return {
    installationId, day, version,
    access: access as UsageReport["access"],
    sites: sites as UsageReport["sites"],
    lockedVideo: input.lockedVideo as boolean,
    popupOpened: input.popupOpened as boolean,
    clickedBuy: input.clickedBuy as boolean,
  };
}
