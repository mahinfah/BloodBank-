import { ComponentType, Urgency } from '../db/index.js';

export interface Rules {
  donors_per_round: number;
  round_radii_km: number[];
  round_wait_minutes_critical: number;
  round_wait_minutes_urgent: number;
  round_wait_minutes_normal: number;
  max_donors_asked: number;
  standby_donors: number;
  stock_hold_minutes: number;
  stock_search_radius_km: number;
  critical_reminder_minutes: number;
  critical_admin_minutes: number;
  request_max_units: number;
  circle_lead_days: number;
  donor_min_age: number;
  donor_max_age: number;
  donor_min_weight_kg: number;
  waiting_days_male: number;
  waiting_days_female: number;
}

interface RuleInfo {
  start: number | number[];
  min: number;
  max: number;
  about: string;
  /** Medical or hospital values that a blood bank must confirm before launch. */
  mustConfirm?: boolean;
}

export const RULES: Record<keyof Rules, RuleInfo> = {
  donors_per_round: {
    start: 5,
    min: 1,
    max: 20,
    about: 'Donors asked in one round',
  },
  round_radii_km: {
    start: [5, 10, 20, 50],
    min: 1,
    max: 500,
    about: 'Distance of each round in km, smallest first',
  },
  round_wait_minutes_critical: {
    start: 5,
    min: 1,
    max: 1440,
    about: 'Wait before the next round, critical',
  },
  round_wait_minutes_urgent: {
    start: 15,
    min: 1,
    max: 1440,
    about: 'Wait before the next round, urgent',
  },
  round_wait_minutes_normal: {
    start: 30,
    min: 1,
    max: 1440,
    about: 'Wait before the next round, normal',
  },
  max_donors_asked: {
    start: 20,
    min: 1,
    max: 200,
    about: 'Most donors asked for one request',
  },
  standby_donors: {
    start: 1,
    min: 0,
    max: 5,
    about: 'Extra donors kept on standby',
  },
  stock_hold_minutes: {
    start: 240,
    min: 5,
    max: 2880,
    about: 'How long stock stays reserved',
    mustConfirm: true,
  },
  stock_search_radius_km: {
    start: 20,
    min: 0,
    max: 500,
    about: 'How far other hospitals are searched for stock',
    mustConfirm: true,
  },
  critical_reminder_minutes: {
    start: 10,
    min: 1,
    max: 1440,
    about: 'Remind staff about an unanswered critical request',
    mustConfirm: true,
  },
  critical_admin_minutes: {
    start: 20,
    min: 2,
    max: 1440,
    about: 'Then alert admins, who may approve it',
    mustConfirm: true,
  },
  request_max_units: {
    start: 10,
    min: 1,
    max: 50,
    about: 'Most units in one request',
  },
  circle_lead_days: {
    start: 3,
    min: 1,
    max: 14,
    about: 'Days before a circle date that its request is created',
  },
  donor_min_age: {
    start: 18,
    min: 16,
    max: 30,
    about: 'Youngest donor age',
    mustConfirm: true,
  },
  donor_max_age: {
    start: 60,
    min: 40,
    max: 75,
    about: 'Oldest donor age',
    mustConfirm: true,
  },
  donor_min_weight_kg: {
    start: 50,
    min: 40,
    max: 80,
    about: 'Lowest donor weight in kg',
    mustConfirm: true,
  },
  waiting_days_male: {
    start: 120,
    min: 56,
    max: 365,
    about: 'Days a man waits between donations',
    mustConfirm: true,
  },
  waiting_days_female: {
    start: 180,
    min: 56,
    max: 365,
    about: 'Days a woman waits between donations',
    mustConfirm: true,
  },
};

export const isRuleKey = (key: string): key is keyof Rules =>
  Object.hasOwn(RULES, key);

export function startingRules(): Rules {
  return Object.fromEntries(
    Object.entries(RULES).map(([k, r]) => [k, structuredClone(r.start)]),
  ) as unknown as Rules;
}

/** Returns what is wrong with a new value, or null when it can be saved. */
export function ruleProblem(
  key: keyof Rules,
  value: unknown,
  current: Rules,
): string | null {
  const { start, min, max } = RULES[key];
  const ok = (n: unknown) =>
    typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

  if (Array.isArray(start)) {
    if (!Array.isArray(value) || value.length < 1 || value.length > 10) {
      return `${key} must be a list of 1 to 10 numbers`;
    }
    if (!value.every(ok)) return `Each number must be whole, ${min} to ${max}`;
    if (value.some((n, i) => i > 0 && n <= value[i - 1])) {
      return 'Each distance must be larger than the one before it';
    }
    return null;
  }
  if (!ok(value)) return `${key} must be a whole number, ${min} to ${max}`;

  const next = { ...current, [key]: value } as Rules;
  if (next.donor_min_age >= next.donor_max_age) {
    return 'The youngest age must be below the oldest age';
  }
  if (next.critical_reminder_minutes >= next.critical_admin_minutes) {
    return 'Staff must be reminded before admins are alerted';
  }
  return null;
}

export const roundWait = (rules: Rules, urgency: Urgency) =>
  ({
    [Urgency.CRITICAL]: rules.round_wait_minutes_critical,
    [Urgency.URGENT]: rules.round_wait_minutes_urgent,
    [Urgency.NORMAL]: rules.round_wait_minutes_normal,
  })[urgency];

/** Platelets and plasma follow other donation rules, so donors are not asked for them. */
export const usesDonorRounds = (component: ComponentType) =>
  component === ComponentType.RED_CELLS ||
  component === ComponentType.WHOLE_BLOOD;
