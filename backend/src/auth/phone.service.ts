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
import { PhoneVerification, User } from '../db/index.js';

const CODE_MINUTES = 10;
const MAX_WRONG = 5;
const CODES_PER_HOUR = 5;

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
  private readonly logger = new Logger('SMS');

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  async start(userId: number) {
    if (this.config.get('SMS_DRIVER') !== 'console') {
      throw new ServiceUnavailableException('SMS sending is not set up yet');
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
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
          codeHash: this.hash(userId, code),
          expiresAt: minutesFrom(new Date(), CODE_MINUTES),
        }),
      );
      return user.phone;
    });
    this.send(phone, `Your blood bank code is ${code}`);
    return { sent: true, expiresInMinutes: CODE_MINUTES };
  }

  async confirm(userId: number, code: string) {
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

  async status(userId: number) {
    const user = await this.dataSource.manager.findOneOrFail(User, {
      where: { id: userId },
    });
    return { verified: !!user.phoneVerifiedAt };
  }

  private hash(userId: number, code: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update(`phone:${userId}:${code}`)
      .digest('hex');
  }

  /** Connect the chosen SMS provider here. Only the console driver exists so far. */
  private send(phone: string, text: string) {
    this.logger.log(`To ${phone}: ${text}`);
  }
}
