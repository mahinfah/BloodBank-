import { Gender } from '../db/index.js';
import { startingRules } from '../settings/rules.js';
import { ageOn, checkEligibility } from './eligibility.service.js';

describe('checkEligibility', () => {
  const rules = startingRules();
  const donor = {
    dateOfBirth: '1998-05-10',
    weightKg: 70,
    gender: Gender.MALE,
    lastDonationDate: null,
    selfReportedDonationDate: null,
  };
  const check = (changes: object, on = '2026-12-01') =>
    checkEligibility({ ...donor, ...changes }, rules, on);

  it('accepts a donor who meets every rule', () => {
    expect(check({})).toEqual({
      eligible: true,
      reasons: [],
      readyAgainOn: null,
    });
  });

  it('uses 120 days for men and 180 for women', () => {
    const last = { lastDonationDate: '2026-08-10' };
    expect(check(last).readyAgainOn).toBe('2026-12-08');
    expect(check({ ...last, gender: Gender.FEMALE }).readyAgainOn).toBe(
      '2027-02-06',
    );
  });

  it('uses the longer period when the gender is not stated', () => {
    expect(
      check({ gender: null, lastDonationDate: '2026-08-10' }).readyAgainOn,
    ).toBe('2027-02-06');
  });

  it('is ready on the day itself, not the day before', () => {
    const last = { lastDonationDate: '2026-08-10' };
    expect(check(last, '2026-12-07').eligible).toBe(false);
    expect(check(last, '2026-12-08').eligible).toBe(true);
  });

  it('uses the later of the hospital record and the donor’s own date', () => {
    expect(
      check({
        lastDonationDate: '2026-01-01',
        selfReportedDonationDate: '2026-11-20',
      }).eligible,
    ).toBe(false);
  });

  it('checks weight and age', () => {
    expect(check({ weightKg: 49.5 }).eligible).toBe(false);
    expect(ageOn('2008-12-02', '2026-12-01')).toBe(17);
    expect(ageOn('2008-12-01', '2026-12-01')).toBe(18);
  });
});
