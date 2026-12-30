import { Injectable } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import {
  Channel,
  HospitalStaff,
  Notification,
  PushSubscription,
  Role,
  StaffStatus,
  User,
} from '../db/index.js';

export interface Alert {
  /** Names the event. The same key never alerts the same person twice. */
  key: string;
  title: string;
  body: string;
}

/**
 * Saves alerts in the same transaction as the change that caused them.
 * NotificationSender delivers them afterwards, so a slow mail server never blocks a request.
 * Alerts must never contain a patient's name or anyone's phone number.
 */
@Injectable()
export class NotificationsService {
  async notify(manager: EntityManager, userIds: number[], alert: Alert) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    const subscribed = await manager.find(PushSubscription, {
      where: { userId: In(ids) },
      select: { id: true, userId: true },
    });
    const withPush = new Set(subscribed.map((s) => s.userId));
    const rows = ids.flatMap((userId) => {
      const row = {
        userId,
        dedupKey: alert.key,
        title: alert.title,
        body: alert.body,
      };
      const email = { ...row, channel: Channel.EMAIL };
      return withPush.has(userId)
        ? [email, { ...row, channel: Channel.WEB_PUSH }]
        : [email];
    });
    await manager
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values(rows)
      .orIgnore()
      .execute();
  }

  async notifyStaff(manager: EntityManager, hospitalId: number, alert: Alert) {
    const staff = await manager.find(HospitalStaff, {
      where: { hospitalId, status: StaffStatus.ACTIVE },
    });
    await this.notify(
      manager,
      staff.flatMap((s) => (s.userId ? [s.userId] : [])),
      alert,
    );
  }

  async notifyAdmins(manager: EntityManager, alert: Alert) {
    const admins = await manager.find(User, {
      where: { role: Role.ADMIN, isActive: true },
    });
    await this.notify(
      manager,
      admins.map((a) => a.id),
      alert,
    );
  }
}
