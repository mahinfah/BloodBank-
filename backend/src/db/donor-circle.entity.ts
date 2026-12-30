import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BloodGroup, ComponentType } from './enums/index.js';
import { Hospital } from './hospital.entity.js';
import { Patient } from './patient.entity.js';
import { User } from './user.entity.js';

/** A patient who needs blood again and again, and the donors who agreed to take turns. */
@Entity('donor_circles')
@Index('uq_donor_circle_active', ['patientId'], {
  unique: true,
  where: '"is_active"',
})
@Check('chk_circle_interval', '"interval_days" BETWEEN 7 AND 365')
@Check('chk_circle_units', '"units_needed" > 0')
export class DonorCircle {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'requester_id' }) requesterId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'requester_id' })
  requester: Relation<User>;
  @Column({ name: 'patient_id' }) patientId: number;
  @ManyToOne(() => Patient, { nullable: false })
  @JoinColumn({ name: 'patient_id' })
  patient: Relation<Patient>;
  @Column({ name: 'hospital_id' }) hospitalId: number;
  @ManyToOne(() => Hospital, { nullable: false })
  @JoinColumn({ name: 'hospital_id' })
  hospital: Relation<Hospital>;
  @Column({
    name: 'blood_group',
    type: 'enum',
    enum: BloodGroup,
    enumName: 'blood_group_enum',
  })
  bloodGroup: BloodGroup;
  @Column({
    name: 'component_type',
    type: 'enum',
    enum: ComponentType,
    enumName: 'component_type_enum',
  })
  componentType: ComponentType;
  @Column({ name: 'units_needed' }) unitsNeeded: number;
  @Column({ name: 'interval_days' }) intervalDays: number;
  @Column({ name: 'next_date', type: 'date' }) nextDate: string;
  @Column({ name: 'contact_consent', default: false }) contactConsent: boolean;
  @Column({ name: 'is_active', default: true }) isActive: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
