import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from './user.entity.js';

@Entity('blocks')
@Unique('uq_block', ['blockerId', 'blockedId'])
@Check('chk_no_self_block', '"blocker_id" <> "blocked_id"')
export class Block {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'blocker_id' }) blockerId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'blocker_id' })
  blocker: Relation<User>;
  @Column({ name: 'blocked_id' }) blockedId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'blocked_id' })
  blocked: Relation<User>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
