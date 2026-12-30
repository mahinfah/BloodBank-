import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Channel, NotificationStatus } from './enums/index.js';
import { User } from './user.entity.js';

/** An alert waiting to be sent, and what happened to it. */
@Entity('notifications')
@Unique('uq_notification', ['dedupKey', 'userId', 'channel'])
@Index('idx_notifications_due', ['nextTryAt'], {
  where: `"status" = 'PENDING'`,
})
export class Notification {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'user_id' }) userId: number;
  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'user_id' })
  user: Relation<User>;
  @Column({ type: 'enum', enum: Channel, enumName: 'channel_enum' })
  channel: Channel;
  // Names the event, such as "ask:12". The same event can never alert the same person twice.
  @Column({ name: 'dedup_key', length: 150 }) dedupKey: string;
  @Column({ length: 150 }) title: string;
  @Column({ type: 'text' }) body: string;
  @Column({
    type: 'enum',
    enum: NotificationStatus,
    enumName: 'notification_status_enum',
    default: NotificationStatus.PENDING,
  })
  status: NotificationStatus;
  @Column({ default: 0 }) tries: number;
  @Column({ name: 'next_try_at', type: 'timestamptz', default: () => 'now()' })
  nextTryAt: Date;
  @Column({ name: 'last_error', type: 'text', nullable: true }) lastError:
    string | null;
  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
