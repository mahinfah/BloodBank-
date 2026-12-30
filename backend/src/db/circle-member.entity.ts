import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { DonorCircle } from './donor-circle.entity.js';
import { MemberStatus } from './enums/index.js';
import { User } from './user.entity.js';

/** A donor is ACTIVE only after accepting the invitation. */
@Entity('circle_members')
@Unique('uq_circle_member', ['circleId', 'donorId'])
export class CircleMember {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'circle_id' }) circleId: number;
  @ManyToOne(() => DonorCircle, { nullable: false })
  @JoinColumn({ name: 'circle_id' })
  circle: Relation<DonorCircle>;
  @Column({ name: 'donor_id' }) donorId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'donor_id' })
  donor: Relation<User>;
  @Column({
    type: 'enum',
    enum: MemberStatus,
    enumName: 'member_status_enum',
    default: MemberStatus.INVITED,
  })
  status: MemberStatus;
  // Times this member was asked. The lowest number is asked next.
  @Column({ default: 0 }) turn: number;
  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
