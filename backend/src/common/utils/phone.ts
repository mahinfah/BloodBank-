/** Turns 017..., 88017... and +88017... into one form, so one number is one account. */
export function normalisePhone(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const digits = value.replace(/[\s-]/g, '');
  if (/^01\d{9}$/.test(digits)) return `+88${digits}`;
  if (/^8801\d{9}$/.test(digits)) return `+${digits}`;
  return digits;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0];
