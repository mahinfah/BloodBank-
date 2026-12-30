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
import { User } from './user.entity.js';

/** A browser that agreed to receive alerts. */
@Entity('push_subscriptions')
@Unique('uq_push_endpoint', ['endpoint'])
export class PushSubscription {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'user_id' }) userId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;
  @Column({ type: 'text' }) endpoint: string;
  @Column({ length: 255 }) p256dh: string;
  @Column({ length: 255 }) auth: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
