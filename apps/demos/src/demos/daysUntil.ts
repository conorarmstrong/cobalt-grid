/**
 * Whole calendar days from today to a `YYYY-MM-DD` date. Both sides are taken as dates with no
 * time of day: today by the viewer's calendar, the target as written. Zero means today.
 */
export function daysUntil(date: string, now: Date = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((Date.parse(`${date}T00:00:00Z`) - today) / 86400000);
}
