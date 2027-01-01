import { addDays, dhakaDate } from '../common/utils/dates.js';

/** One chart, ready to draw. Every series has exactly one number per label. */
export interface Chart {
  id: string;
  type: 'bar' | 'line' | 'doughnut';
  title: string;
  /** What the numbers count, such as "units". */
  unit: string;
  labels: string[];
  series: { name: string; data: number[] }[];
}

export type Row = Record<string, unknown>;

/** The last `count` calendar months in Bangladesh as YYYY-MM, oldest first, with this month last. */
export function lastMonths(count: number, now = new Date()): string[] {
  const months = [dhakaDate(now).slice(0, 7)];
  while (months.length < count) {
    // The day before the first of a month is in the month before it.
    months.unshift(addDays(`${months[0]}-01`, -1).slice(0, 7));
  }
  return months;
}

/** Puts database rows in label order. A label without a row counts as 0, so no gap appears. */
export function column(
  rows: Row[],
  key: string,
  labels: readonly string[],
  value: string,
): number[] {
  const found = new Map(rows.map((r) => [r[key], Number(r[value])]));
  return labels.map((label) => found.get(label) ?? 0);
}
