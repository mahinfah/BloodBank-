import { column, lastMonths } from './chart.js';

describe('Chart helpers', () => {
  it('counts months back over the new year', () => {
    expect(lastMonths(3, new Date('2026-01-15T00:00:00Z'))).toEqual([
      '2025-11',
      '2025-12',
      '2026-01',
    ]);
  });

  it('starts the month at midnight in Bangladesh, not in UTC', () => {
    expect(lastMonths(1, new Date('2026-01-31T17:59:00Z'))).toEqual([
      '2026-01',
    ]);
    expect(lastMonths(1, new Date('2026-01-31T18:00:00Z'))).toEqual([
      '2026-02',
    ]);
  });

  it('fills missing labels with 0 and keeps the label order', () => {
    const rows = [
      { month: '2026-03', units: 4 },
      { month: '2026-01', units: 2 },
    ];
    expect(
      column(rows, 'month', ['2026-01', '2026-02', '2026-03'], 'units'),
    ).toEqual([2, 0, 4]);
  });
});
