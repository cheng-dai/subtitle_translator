// Totals for the owner's dashboard at cheng.build/lingon/stats. Only counts
// leave this function: never an installation hash or a single row.

export interface UsageDayRow {
  installation_hash: string;
  day: string;
  access: string;
  sites: string[];
  locked_video: boolean;
  popup_opened: boolean;
  clicked_buy: boolean;
}

export interface AccessPathRow {
  first_trial?: string | null;
  first_ended?: string | null;
  first_locked_video?: string | null;
  first_clicked_buy?: string | null;
  first_paid?: string | null;
}

const ACCESS_FIELD: Record<string, "paid" | "trial" | "ended" | "notStarted"> = {
  paid: "paid", trial: "trial", ended: "ended", not_started: "notStarted",
};

function dayBefore(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function windowStart(today: string, windowDays: number): string {
  return dayBefore(today, windowDays - 1);
}

export function summarizeUsage(rows: UsageDayRow[], paths: AccessPathRow[], today: string, windowDays = 90) {
  const daily = Array.from({ length: windowDays }, (_, index) => ({
    day: dayBefore(today, windowDays - 1 - index),
    installations: 0, svt: 0, urplay: 0, youtube: 0, noSite: 0,
    paid: 0, trial: 0, ended: 0, notStarted: 0, lockedVideo: 0, clickedBuy: 0,
  }));
  const byDay = new Map(daily.map((entry) => [entry.day, entry]));

  const weekStart = dayBefore(today, 6);
  const latest = new Map<string, UsageDayRow>();

  for (const row of rows) {
    const entry = byDay.get(row.day);
    if (entry) {
      entry.installations += 1;
      for (const site of row.sites) if (site === "svt" || site === "urplay" || site === "youtube") entry[site] += 1;
      if (row.sites.length === 0) entry.noSite += 1;
      const access = ACCESS_FIELD[row.access];
      if (access) entry[access] += 1;
      if (row.locked_video) entry.lockedVideo += 1;
      if (row.clicked_buy) entry.clickedBuy += 1;
    }
    if (row.day >= weekStart && row.day <= today) {
      const seen = latest.get(row.installation_hash);
      if (!seen || seen.day < row.day) latest.set(row.installation_hash, row);
    }
  }

  const last7 = { installations: latest.size, paid: 0, trial: 0, ended: 0, notStarted: 0 };
  for (const row of latest.values()) {
    const access = ACCESS_FIELD[row.access];
    if (access) last7[access] += 1;
  }

  const funnel = {
    installations: paths.length,
    tried: paths.filter((path) => path.first_trial).length,
    trialEnded: paths.filter((path) => path.first_ended).length,
    cameBackLocked: paths.filter((path) => path.first_locked_video).length,
    clickedBuy: paths.filter((path) => path.first_clicked_buy).length,
    paid: paths.filter((path) => path.first_paid).length,
  };

  return { today, daily, last7, funnel };
}

// Compares every byte, so the time taken doesn't reveal how much matched.
export function passwordMatches(authorization: string | null, secret: string | undefined): boolean {
  if (!secret || !authorization?.startsWith("Bearer ")) return false;
  const given = new TextEncoder().encode(authorization.slice("Bearer ".length));
  const expected = new TextEncoder().encode(secret);
  let difference = given.length ^ expected.length;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ (given[index] ?? 0);
  return difference === 0;
}
