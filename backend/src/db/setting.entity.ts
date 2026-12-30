import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { User } from './user.entity.js';

/** A rule an admin changed. A rule with no row here uses its starting value. */
@Entity('settings')
export class Setting {
  @PrimaryColumn({ length: 60 }) key: string;
  @Column({ type: 'jsonb' }) value: number | number[];
  @Column({ name: 'updated_by' }) updatedById: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'updated_by' })
  updatedBy: Relation<User>;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
