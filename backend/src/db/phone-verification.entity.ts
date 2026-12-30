import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from './user.entity.js';

/** Why a WhatsApp message did not verify the phone. */
export enum PhoneProblem {
  OTHER_NUMBER = 'OTHER_NUMBER',
  HIDDEN_NUMBER = 'HIDDEN_NUMBER',
}

@Entity('phone_verifications')
@Index('idx_phone_verifications_user', ['userId', 'createdAt'])
export class PhoneVerification {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'user_id' }) userId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;
  // A keyed hash. The code itself is never stored.
  @Index('idx_phone_verifications_code')
  @Column({ name: 'code_hash', length: 64 })
  codeHash: string;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'wrong_tries', default: 0 }) wrongTries: number;
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;
  @Column({ type: 'varchar', length: 20, nullable: true })
  problem: PhoneProblem | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
