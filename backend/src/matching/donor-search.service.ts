import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { dhakaDate } from '../common/utils/dates.js';
import type { BloodRequest } from '../db/index.js';
import type { Rules } from '../settings/rules.js';
import { compatibleGroups } from './compatibility.js';

export interface Candidate {
  donorId: number;
  distanceKm: number | null;
  inCircle: boolean;
}

@Injectable()
export class DonorSearchService {
  /**
   * The next donors to ask. The order is what protects donors and scarce blood:
   *   1. members of the patient's donor circle, whoever has been asked least
   *   2. the exact blood group, so O- donors are kept for patients who need O-
   *   3. the nearest donor
   */
  async find(
    manager: EntityManager,
    request: BloodRequest,
    radiusKm: number,
    limit: number,
    rules: Rules,
  ): Promise<Candidate[]> {
    const groups = compatibleGroups(request.bloodGroup, request.componentType);
    const rows: {
      donor_id: number;
      km: number | null;
      in_circle: boolean;
    }[] = await manager.query(
      `SELECT p.user_id AS donor_id,
              ST_Distance(p.location, h.location) / 1000 AS km,
              m.id IS NOT NULL AS in_circle
         FROM donor_profiles p
         JOIN users u ON u.id = p.user_id
         JOIN hospitals h ON h.id = $1
         LEFT JOIN circle_members m
           ON m.circle_id = $2 AND m.donor_id = p.user_id AND m.status = 'ACTIVE'
        WHERE p.blood_group = ANY($3::blood_group_enum[])
          -- the donor wants to be asked and can answer
          AND u.is_active AND u.phone_verified_at IS NOT NULL
          AND p.is_available AND p.alerts_enabled
          -- close enough, or a circle member who already agreed to help this patient
          AND (m.id IS NOT NULL OR ST_DWithin(p.location, h.location, $4::float8 * 1000))
          -- age, weight and waiting period (same rules as checkEligibility)
          AND p.weight_kg >= $5
          AND date_part('year', age($6::date, p.date_of_birth)) BETWEEN $7 AND $8
          AND (GREATEST(p.last_donation_date, p.self_reported_donation_date) IS NULL
               OR GREATEST(p.last_donation_date, p.self_reported_donation_date)
                  + CASE p.gender WHEN 'MALE' THEN $9::int WHEN 'FEMALE' THEN $10::int
                                  ELSE GREATEST($9::int, $10::int) END <= $6::date)
          -- nobody is asked twice for one request
          AND NOT EXISTS (SELECT 1 FROM request_responses r
                           WHERE r.request_id = $11 AND r.donor_id = p.user_id)
          -- not already promised to another patient
          AND NOT EXISTS (SELECT 1 FROM request_responses r
                           WHERE r.donor_id = p.user_id AND r.status IN ('ACCEPTED', 'STANDBY'))
          -- blocked pairs are never matched, whoever did the blocking
          AND NOT EXISTS (SELECT 1 FROM blocks b
                           WHERE (b.blocker_id = p.user_id AND b.blocked_id = $12)
                              OR (b.blocker_id = $12 AND b.blocked_id = p.user_id))
        ORDER BY (m.id IS NOT NULL) DESC, m.turn ASC,
                 (p.blood_group = $13::blood_group_enum) DESC,
                 km ASC NULLS LAST, p.user_id
        LIMIT $14`,
      [
        request.hospitalId,
        request.circleId,
        groups,
        radiusKm,
        rules.donor_min_weight_kg,
        dhakaDate(),
        rules.donor_min_age,
        rules.donor_max_age,
        rules.waiting_days_male,
        rules.waiting_days_female,
        request.id,
        request.requesterId,
        request.bloodGroup,
        limit,
      ],
    );
    return rows.map((r) => ({
      donorId: r.donor_id,
      distanceKm: r.km,
      inCircle: r.in_circle,
    }));
  }
}
