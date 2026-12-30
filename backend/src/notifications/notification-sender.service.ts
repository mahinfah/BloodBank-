import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import { DataSource } from 'typeorm';
import webpush from 'web-push';
import {
  Channel,
  Notification,
  NotificationStatus,
  PushSubscription,
  User,
} from '../db/index.js';

const MAX_TRIES = 5;
const RETRY_MINUTES = [1, 5, 15, 60];
/** Long enough for a slow server; after it, another copy of the app may try again. */
const CLAIM_MINUTES = 3;

type Outcome = { status: NotificationStatus; error?: string };

@Injectable()
export class NotificationSender {
  private readonly logger = new Logger(NotificationSender.name);
  private readonly mailer: Transporter | null = null;
  private readonly pushReady: boolean;
  private readonly from: string;

  constructor(
    private readonly dataSource: DataSource,
    config: ConfigService,
  ) {
    const host = config.get<string>('MAIL_HOST');
    this.from = config.get<string>('MAIL_FROM') ?? '';
    if (host) {
      const user = config.get<string>('MAIL_USER');
      this.mailer = createTransport({
        host,
        port: Number(config.get('MAIL_PORT')),
        auth: user
          ? { user, pass: config.get<string>('MAIL_PASS') }
          : undefined,
        connectionTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    const [subject, publicKey, privateKey] = [
      'VAPID_SUBJECT',
      'VAPID_PUBLIC_KEY',
      'VAPID_PRIVATE_KEY',
    ].map((k) => config.get<string>(k) ?? '');
    this.pushReady = !!(subject && publicKey && privateKey);
    if (this.pushReady) webpush.setVapidDetails(subject, publicKey, privateKey);
  }

  /** Sends everything that is due. Returns how many alerts were handled. */
  async sendDue(limit = 50): Promise<number> {
    // Claim first and send after, so no database lock is held during a slow send.
    const claimed: [{ id: number }[], number] = await this.dataSource.query(
      `UPDATE notifications SET tries = tries + 1,
              next_try_at = now() + make_interval(mins => $2)
        WHERE id IN (SELECT id FROM notifications
                      WHERE status = 'PENDING' AND next_try_at <= now()
                      ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING id`,
      [limit, CLAIM_MINUTES],
    );
    const ids = claimed[0].map((r) => r.id);
    await Promise.all(ids.map((id) => this.sendOne(id)));
    return ids.length;
  }

  private async sendOne(id: number) {
    const repo = this.dataSource.getRepository(Notification);
    const row = await repo.findOneOrFail({
      where: { id },
      relations: { user: true },
    });
    let outcome: Outcome;
    try {
      outcome = await this.deliver(row, row.user);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      this.logger.warn(`Alert ${id} failed on try ${row.tries}: ${error}`);
      outcome = {
        status:
          row.tries >= MAX_TRIES
            ? NotificationStatus.FAILED
            : NotificationStatus.PENDING,
        error,
      };
    }
    const retry =
      RETRY_MINUTES[Math.min(row.tries, RETRY_MINUTES.length) - 1] ?? 1;
    await repo.update(id, {
      status: outcome.status,
      lastError: outcome.error?.slice(0, 500) ?? null,
      sentAt: outcome.status === NotificationStatus.SENT ? new Date() : null,
      ...(outcome.status === NotificationStatus.PENDING && {
        nextTryAt: new Date(Date.now() + retry * 60_000),
      }),
    });
  }

  private async deliver(row: Notification, user: User): Promise<Outcome> {
    const skip = (error: string) => ({
      status: NotificationStatus.SKIPPED,
      error,
    });
    if (!user.isActive) return skip('Account is suspended');

    if (row.channel === Channel.EMAIL) {
      if (!this.mailer) return skip('Email is not set up');
      await this.mailer.sendMail({
        from: this.from,
        to: user.email,
        subject: row.title,
        text: row.body,
      });
      return { status: NotificationStatus.SENT };
    }

    if (!this.pushReady) return skip('Web alerts are not set up');
    const browsers = await this.dataSource
      .getRepository(PushSubscription)
      .find({ where: { userId: user.id } });
    let sent = 0;
    let lastError: unknown;
    for (const b of browsers) {
      try {
        await webpush.sendNotification(
          { endpoint: b.endpoint, keys: { p256dh: b.p256dh, auth: b.auth } },
          JSON.stringify({ title: row.title, body: row.body }),
          { timeout: 10_000 },
        );
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          // This browser no longer accepts alerts.
          await this.dataSource.getRepository(PushSubscription).delete(b.id);
        } else {
          lastError = e;
        }
      }
    }
    if (sent) return { status: NotificationStatus.SENT };
    if (lastError) throw lastError;
    return skip('No browser is subscribed');
  }
}
