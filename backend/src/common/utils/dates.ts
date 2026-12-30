/** The calendar date in Bangladesh, as YYYY-MM-DD. Waiting periods count calendar days there. */
export function dhakaDate(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(
    at,
  );
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The last minute of a Bangladesh calendar date. */
export const endOfDhakaDay = (date: string) =>
  new Date(`${date}T23:59:00+06:00`);

export const minutesFrom = (at: Date, minutes: number) =>
  new Date(at.getTime() + minutes * 60_000);
