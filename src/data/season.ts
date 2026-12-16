// From 1 December until Tjugondag Knut (13 January), when Swedes take the
// Christmas tree down. Local time, so it follows the person's own calendar.
export function isHolidaySeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 13);
}
