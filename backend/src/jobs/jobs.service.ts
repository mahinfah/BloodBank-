import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { addDays, dhakaDate, minutesFrom } from '../common/utils/dates.js';
import {
  BloodRequest,
  HoldStatus,
  RequestStatus,
  StockHold,
  Urgency,
} from '../db/index.js';
import { DonorCirclesService } from '../donor-circles/donor-circles.service.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { StockSearchService } from '../matching/stock-search.service.js';
import { NotificationSender } from '../notifications/notification-sender.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';

const BATCH = 200;

/**
 * The background queue. It lives in PostgreSQL: every job is a time saved on its own row
 * (next_round_at, expires_at, needed_by, next_date, next_try_at), written in the same
 * transaction as the change that needs it.
 *
 *  - A restart loses nothing. The next tick finds everything that became due meanwhile.
 *  - Two copies of the app never run one job twice. Each locks the row with SKIP LOCKED
 *    and checks that it is still due after getting the lock.
 */
@Injectable()
export class JobsService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(JobsService.name);
  private timer?: NodeJS.Timeout;
  private running: Promise<void> | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly flow: RequestFlowService,
    private readonly stockSearch: StockSearchService,
    private readonly circles: DonorCirclesService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly sender: NotificationSender,
  ) {}

  onApplicationBootstrap() {
    if (!this.config.get<boolean>('JOBS_ENABLED')) return;
    const seconds = Number(this.config.get('JOBS_INTERVAL_SECONDS'));
    this.timer = setInterval(() => {
      // Never start a second pass while one is still running.
      this.running ??= this.tick().finally(() => (this.running = null));
    }, seconds * 1000);
  }

  async onApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }

  /** One pass over everything that is due. */
  async tick(): Promise<void> {
    await this.step('expire requests', () => this.expireRequests());
    await this.step('end stock holds', () => this.endHolds());
    await this.step('run donor rounds', () => this.runRounds());
    await this.step('remind about critical requests', () => this.remind());
    await this.step('run donor circles', () => this.runCircles());
    await this.step('ready-again reminders', () => this.readyAgain());
    await this.step('send alerts', async () => {
      while ((await this.sender.sendDue()) > 0);
    });
  }

  private async step(name: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (e) {
      this.logger.error(`Could not ${name}`, e instanceof Error ? e.stack : e);
    }
  }

  private async expireRequests() {
    const due = await this.ids(
      `SELECT id FROM blood_requests
        WHERE status IN ('PENDING_VERIFICATION','OPEN','STOCK_HELD','SEARCHING','MATCHED')
          AND needed_by <= now() ORDER BY needed_by LIMIT ${BATCH}`,
    );
    await this.eachRequest(due, async (manager, request) => {
      if (this.flow.isLive(request) && request.neededBy <= new Date()) {
        await this.flow.finish(manager, request, RequestStatus.EXPIRED);
      }
    });
  }

  private async endHolds() {
    const due = await this.ids(
      `SELECT DISTINCT request_id AS id FROM stock_holds
        WHERE status = 'ACTIVE' AND expires_at <= now() LIMIT ${BATCH}`,
    );
    await this.eachRequest(due, async (manager, request) => {
      const holds = await manager.findBy(StockHold, {
        requestId: request.id,
        status: HoldStatus.ACTIVE,
      });
      const ended = holds.filter((h) => h.expiresAt <= new Date());
      if (!ended.length) return;
      for (const hold of ended) {
        await this.stockSearch.freeHolds(
          manager,
          request.id,
          HoldStatus.EXPIRED,
          hold.id,
        );
      }
      await this.flow.search(manager, request);
    });
  }

  private async runRounds() {
    const due = await this.ids(
      `SELECT id FROM blood_requests WHERE next_round_at <= now()
        ORDER BY urgency DESC, next_round_at LIMIT ${BATCH}`,
    );
    await this.eachRequest(due, async (manager, request) => {
      if (!request.nextRoundAt || request.nextRoundAt > new Date()) return;
      if (request.status === RequestStatus.SEARCHING) {
        await this.flow.runRound(manager, request);
      } else if (request.status === RequestStatus.OPEN) {
        // Platelets and plasma: look in stock again.
        await this.flow.search(manager, request);
      }
    });
  }

  private async remind() {
    const rules = await this.settings.rules();
    const waiting = await this.ids(
      `SELECT id FROM blood_requests
        WHERE status = 'PENDING_VERIFICATION' AND urgency = 'CRITICAL'
          AND ((staff_reminded_at IS NULL AND created_at <= now() - make_interval(mins => $1))
            OR (admin_alerted_at IS NULL AND created_at <= now() - make_interval(mins => $2)))
        LIMIT ${BATCH}`,
      [rules.critical_reminder_minutes, rules.critical_admin_minutes],
    );
    await this.eachRequest(waiting, async (manager, request) => {
      if (
        request.status !== RequestStatus.PENDING_VERIFICATION ||
        request.urgency !== Urgency.CRITICAL
      ) {
        return;
      }
      const now = new Date();
      const late = (minutes: number) =>
        minutesFrom(request.createdAt, minutes) <= now;
      const body = `Critical request ${request.id} has had no answer from the hospital.`;
      if (!request.staffRemindedAt && late(rules.critical_reminder_minutes)) {
        request.staffRemindedAt = now;
        await this.notifications.notifyStaff(manager, request.hospitalId, {
          key: `critical-reminder:${request.id}`,
          title: `CRITICAL request ${request.id} is still waiting`,
          body,
        });
      }
      if (!request.adminAlertedAt && late(rules.critical_admin_minutes)) {
        request.adminAlertedAt = now;
        await this.notifications.notifyAdmins(manager, {
          key: `critical-admin:${request.id}`,
          title: `CRITICAL request ${request.id} needs an admin`,
          body: `${body} You can approve it now with a reason.`,
        });
      }
      await manager.save(request);
    });
  }

  private async runCircles() {
    const { circle_lead_days } = await this.settings.rules();
    const due = await this.ids(
      `SELECT id FROM donor_circles WHERE is_active AND next_date <= $1 LIMIT ${BATCH}`,
      [addDays(dhakaDate(), circle_lead_days)],
    );
    for (const id of due) {
      await this.step(`run donor circle ${id}`, () => this.circles.runDue(id));
    }
  }

  /** One reminder per donation, on the day the waiting period ends. */
  private async readyAgain() {
    const rules = await this.settings.rules();
    await this.dataSource.transaction(async (manager) => {
      const today = dhakaDate();
      const ready: { user_id: number; last: string }[] = await manager.query(
        `WITH d AS (
           SELECT p.id, p.user_id,
                  GREATEST(p.last_donation_date, p.self_reported_donation_date) AS last,
                  CASE p.gender WHEN 'MALE' THEN $2::int WHEN 'FEMALE' THEN $3::int
                                ELSE GREATEST($2::int, $3::int) END AS days
             FROM donor_profiles p JOIN users u ON u.id = p.user_id AND u.is_active
            WHERE p.ready_reminder_enabled)
         SELECT d.user_id, d.last::text AS last FROM d
           JOIN donor_profiles p ON p.id = d.id
          WHERE d.last + d.days BETWEEN $1::date - 7 AND $1::date
            AND p.ready_reminded_for IS DISTINCT FROM d.last
          LIMIT ${BATCH} FOR UPDATE OF p SKIP LOCKED`,
        [today, rules.waiting_days_male, rules.waiting_days_female],
      );
      for (const donor of ready) {
        await manager.query(
          'UPDATE donor_profiles SET ready_reminded_for = $2 WHERE user_id = $1',
          [donor.user_id, donor.last],
        );
        await this.notifications.notify(manager, [donor.user_id], {
          key: `ready-again:${donor.last}`,
          title: 'You can donate blood again',
          body: 'Your waiting period has ended. Thank you for being a donor. You can turn this reminder off in your profile.',
        });
      }
    });
  }

  private async ids(sql: string, params: unknown[] = []): Promise<number[]> {
    const rows: { id: number }[] = await this.dataSource.query(sql, params);
    return rows.map((r) => r.id);
  }

  /** One transaction per request, so one bad row cannot stop the others. */
  private async eachRequest(
    ids: number[],
    work: (manager: EntityManager, request: BloodRequest) => Promise<void>,
  ) {
    for (const id of ids) {
      await this.step(`handle request ${id}`, () =>
        this.dataSource.transaction(async (manager) => {
          const request = await manager.findOne(BloodRequest, {
            where: { id },
            lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
          });
          // Null means another copy of the app is working on it.
          if (request) await work(manager, request);
        }),
      );
    }
  }
}
