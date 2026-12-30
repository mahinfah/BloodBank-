import { RequestResponse } from './request-response.entity.js';
import {
  Check,
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  OneToOne,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from './user.entity.js';
import { Hospital } from './hospital.entity.js';
import { BloodRequest } from './blood-request.entity.js';
import { DonationCamp } from './donation-camp.entity.js';

@Entity('donations')
@Check(
  'chk_donation_units_for_request',
  '"units_for_request" BETWEEN 0 AND "units"',
)
@Check('chk_donation_units', '"units" BETWEEN 1 AND 2')
export class Donation {
  @PrimaryGeneratedColumn() id: number;

  @Column({ name: 'donor_id' }) donorId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'donor_id' })
  donor: Relation<User>;

  @Column({ name: 'hospital_id' }) hospitalId: number;
  @ManyToOne(() => Hospital, { nullable: false })
  @JoinColumn({ name: 'hospital_id' })
  hospital: Relation<Hospital>;

  @Column({ name: 'request_id', type: 'int', nullable: true }) requestId:
    number | null;
  @ManyToOne(() => BloodRequest, { nullable: true })
  @JoinColumn({ name: 'request_id' })
  request: Relation<BloodRequest> | null;

  @Column({ name: 'camp_id', type: 'int', nullable: true }) campId:
    number | null;
  @ManyToOne(() => DonationCamp, { nullable: true })
  @JoinColumn({ name: 'camp_id' })
  camp: Relation<DonationCamp> | null;

  @Column({ name: 'response_id', type: 'int', nullable: true, unique: true })
  responseId: number | null;
  @OneToOne(() => RequestResponse, { nullable: true })
  @JoinColumn({ name: 'response_id' })
  response: Relation<RequestResponse> | null;
  @Column() units: number;
  // How many of these units went to the request. The rest stays in stock.
  @Column({ name: 'units_for_request', default: 0 }) unitsForRequest: number;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @Column({ name: 'donated_at', type: 'timestamptz', default: () => 'now()' })
  donatedAt: Date;
}
