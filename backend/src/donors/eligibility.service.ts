import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { addDays, dhakaDate } from '../common/utils/dates.js';
import { DonorProfile, Gender } from '../db/index.js';
import type { Rules } from '../settings/rules.js';
import { SettingsService } from '../settings/settings.service.js';

type HealthFacts = Pick<
  DonorProfile,
  | 'dateOfBirth'
  | 'weightKg'
  | 'gender'
  | 'lastDonationDate'
  | 'selfReportedDonationDate'
>;

/** Without a stated gender the longer waiting period is used, which is the safer choice. */
export function waitingDays(gender: Gender | null, rules: Rules): number {
  if (gender === Gender.MALE) return rules.waiting_days_male;
  if (gender === Gender.FEMALE) return rules.waiting_days_female;
  return Math.max(rules.waiting_days_male, rules.waiting_days_female);
}

/** The later of the hospital's record and what the donor told us. */
export function lastDonation(p: HealthFacts): string | null {
  const dates = [p.lastDonationDate, p.selfReportedDonationDate].filter(
    (d): d is string => !!d,
  );
  return dates.sort().at(-1) ?? null;
}

export function ageOn(dateOfBirth: string, date: string): number {
  const years = Number(date.slice(0, 4)) - Number(dateOfBirth.slice(0, 4));
  return date.slice(5) < dateOfBirth.slice(5) ? years - 1 : years;
}

export function checkEligibility(p: HealthFacts, rules: Rules, on: string) {
  const reasons: string[] = [];
  const age = ageOn(p.dateOfBirth, on);
  if (age < rules.donor_min_age || age > rules.donor_max_age) {
    reasons.push(
      `Donors must be ${rules.donor_min_age} to ${rules.donor_max_age} years old`,
    );
  }
  if (Number(p.weightKg) < rules.donor_min_weight_kg) {
    reasons.push(`Donors must weigh at least ${rules.donor_min_weight_kg} kg`);
  }
  const last = lastDonation(p);
  const readyAgainOn = last
    ? addDays(last, waitingDays(p.gender, rules))
    : null;
  if (readyAgainOn && readyAgainOn > on) {
    reasons.push(`Donated recently; can donate again on ${readyAgainOn}`);
  }
  return { eligible: reasons.length === 0, reasons, readyAgainOn };
}

@Injectable()
export class EligibilityService {
  constructor(private readonly settings: SettingsService) {}

  async check(p: HealthFacts, at = new Date(), manager?: EntityManager) {
    return checkEligibility(
      p,
      await this.settings.rules(manager),
      dhakaDate(at),
    );
  }

  async assertEligible(
    p: HealthFacts,
    at = new Date(),
    manager?: EntityManager,
  ) {
    const result = await this.check(p, at, manager);
    if (!result.eligible) {
      throw new ConflictException(result.reasons.join('; '));
    }
  }
}
