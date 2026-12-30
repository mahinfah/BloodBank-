import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { DataSource, IsNull, MoreThan, type EntityManager } from 'typeorm';
import { minutesFrom } from '../common/utils/dates.js';
import { PhoneProblem, PhoneVerification, User } from '../db/index.js';

const CODE_MINUTES = 10;
const MAX_WRONG = 5;
const CODES_PER_HOUR = 5;
// Letters and digits that are hard to mix up.
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Used wherever a verified phone is a condition: sending a request, or answering one. */
export async function assertPhoneVerified(
  manager: EntityManager,
  userId: number,
) {
  const user = await manager.findOneOrFail(User, { where: { id: userId } });
  if (!user.phoneVerifiedAt) {
    throw new ForbiddenException('Verify your phone number first');
  }
}

@Injectable()
export class PhoneService {
  private readonly logger = new Logger('PhoneCheck');

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async start(userId: number) {
    const way = this.config.get<string>('PHONE_CHECK');
    if (way !== 'console' && way !== 'whatsapp') {
      throw new ServiceUnavailableException(
        'The phone check is not set up yet',
      );
    }
    const code =
      way === 'whatsapp'
        ? Array.from({ length: 8 }, () => LETTERS[randomInt(32)]).join('')
        : String(randomInt(0, 1_000_000)).padStart(6, '0');
    const phone = await this.dataSource.transaction(async (manager) => {
      // Locking the account stops many clicks at once from passing the hourly limit.
      const user = await manager.findOneOrFail(User, {
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (user.phoneVerifiedAt) {
        throw new ConflictException('Your phone is already verified');
      }
      const recent = await manager.count(PhoneVerification, {
        where: { userId, createdAt: MoreThan(minutesFrom(new Date(), -60)) },
      });
      if (recent >= CODES_PER_HOUR) {
        throw new HttpException('Too many codes. Try again in an hour', 429);
      }
      await manager.save(
        manager.create(PhoneVerification, {
          userId,
          codeHash:
            way === 'whatsapp'
              ? this.hashWhatsApp(code)
              : this.hash(userId, code),
          expiresAt: minutesFrom(new Date(), CODE_MINUTES),
        }),
      );
      return user.phone;
    });
    if (way === 'whatsapp') {
      const message = `Verify my phone for the blood bank website: BB-${code}`;
      const number = this.config.getOrThrow<string>('WHATSAPP_NUMBER');
      return {
        way,
        message,
        whatsappNumber: `+${number}`,
        link: `https://wa.me/${number}?text=${encodeURIComponent(message)}`,
        expiresInMinutes: CODE_MINUTES,
      };
    }
    this.logger.log(`To ${phone}: Your blood bank code is ${code}`);
    return { way, expiresInMinutes: CODE_MINUTES };
  }

  /** Only for codes that we sent to the phone, so not for WhatsApp. */
  async confirm(userId: number, code: string) {
    // With WhatsApp the person already sees the code, so typing it proves nothing.
    if (this.config.get('PHONE_CHECK') !== 'console') {
      throw new BadRequestException('Send the code with WhatsApp instead');
    }
    const ok = await this.dataSource.transaction(async (manager) => {
      const latest = await manager.findOne(PhoneVerification, {
        where: { userId, usedAt: IsNull() },
        order: { id: 'DESC' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!latest || latest.expiresAt <= new Date()) {
        throw new BadRequestException(
          'The code has expired. Ask for a new one',
        );
      }
      if (latest.wrongTries >= MAX_WRONG) {
        throw new BadRequestException(
          'Too many wrong tries. Ask for a new code',
        );
      }
      const matches = timingSafeEqual(
        Buffer.from(latest.codeHash, 'hex'),
        Buffer.from(this.hash(userId, code), 'hex'),
      );
      if (matches) {
        latest.usedAt = new Date();
        await manager.update(User, userId, { phoneVerifiedAt: new Date() });
      } else {
        latest.wrongTries += 1;
      }
      await manager.save(latest);
      return matches;
    });
    // Thrown after the commit, so the wrong try is still counted.
    if (!ok) throw new BadRequestException('Wrong code');
    return { verified: true };
  }

  /**
   * The code tells us which account is asking. The phone is verified only when
   * the message also came from that account's own number.
   */
  async receiveWhatsApp(from: string | null, text: string) {
    const code = /\bBB-([A-Z2-9]{8})\b/i.exec(text)?.[1].toUpperCase();
    if (!code) return;
    await this.dataSource.transaction(async (manager) => {
      const check = await manager.findOne(PhoneVerification, {
        where: {
          codeHash: this.hashWhatsApp(code),
          usedAt: IsNull(),
          expiresAt: MoreThan(new Date()),
        },
        lock: { mode: 'pessimistic_write' },
      });
      // Also the normal case when Meta delivers the same message twice.
      if (!check) return;
      const user = await manager.findOneByOrFail(User, { id: check.userId });
      if (from && `+${from}` === user.phone) {
        check.usedAt = new Date();
        check.problem = null;
        await manager.update(User, user.id, { phoneVerifiedAt: new Date() });
      } else {
        // The code stays valid, so the person can try again from the right phone.
        check.problem = from
          ? PhoneProblem.OTHER_NUMBER
          : PhoneProblem.HIDDEN_NUMBER;
      }
      await manager.save(check);
    });
  }

  /** The web app asks this every few seconds while the person is in WhatsApp. */
  async status(userId: number) {
    const manager = this.dataSource.manager;
    const user = await manager.findOneOrFail(User, { where: { id: userId } });
    if (user.phoneVerifiedAt) return { verified: true, problem: null };
    const latest = await manager.findOne(PhoneVerification, {
      where: { userId },
      order: { id: 'DESC' },
    });
    return { verified: false, problem: latest?.problem ?? null };
  }

  private hash(userId: number, code: string) {
    return this.hmac(`phone:${userId}:${code}`);
  }

  private hashWhatsApp(code: string) {
    return this.hmac(`whatsapp:${code}`);
  }

  private hmac(text: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update(text)
      .digest('hex');
  }
}
