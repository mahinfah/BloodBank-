import type { Point } from 'typeorm';
import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  Unique,
  Index,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from './user.entity.js';
import { BloodGroup, Gender } from './enums/index.js';

@Entity('donor_profiles')
@Unique('uq_donor_profile_user', ['userId'])
@Index('idx_donor_profiles_location', ['location'], { spatial: true })
export class DonorProfile {
  @PrimaryGeneratedColumn() id: number;

  @Column({ name: 'user_id' }) userId: number; // one profile per user
  @OneToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;

  @Column({
    name: 'blood_group',
    type: 'enum',
    enum: BloodGroup,
    enumName: 'blood_group_enum',
  })
  bloodGroup: BloodGroup;
  @Column({ name: 'date_of_birth', type: 'date' }) dateOfBirth: string;
  @Column({ name: 'weight_kg', type: 'numeric', precision: 5, scale: 2 })
  weightKg: number;
  @Column({
    type: 'enum',
    enum: Gender,
    enumName: 'gender_enum',
    nullable: true,
  })
  gender: Gender | null;
  @Column({ length: 100 }) city: string;
  @Column({ type: 'varchar', length: 100, nullable: true }) area: string | null;
  @Column({ name: 'is_available', default: true }) isAvailable: boolean;
  @Column({ name: 'last_donation_date', type: 'date', nullable: true })
  lastDonationDate: string | null;
  // Told to us by the donor, for blood given elsewhere. Hospital records never overwrite it.
  @Column({ name: 'self_reported_donation_date', type: 'date', nullable: true })
  selfReportedDonationDate: string | null;
  // Rounded to about 1 km before it is saved, so the exact home is never stored.
  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  location: Point | null;
  @Column({ name: 'alerts_enabled', default: true }) alertsEnabled: boolean;
  @Column({ name: 'ready_reminder_enabled', default: true })
  readyReminderEnabled: boolean;
  @Column({ name: 'ready_reminded_for', type: 'date', nullable: true })
  readyRemindedFor: string | null;
}
