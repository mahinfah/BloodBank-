import { registerDecorator } from 'class-validator';

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/** A real date written as YYYY-MM-DD. */
export const IsCalendarDate = () => (target: object, propertyName: string) =>
  registerDecorator({
    name: 'isCalendarDate',
    target: target.constructor,
    propertyName,
    validator: {
      validate: isCalendarDate,
      defaultMessage: () => `${propertyName} must be a date like 2001-05-20`,
    },
  });
