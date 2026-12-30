import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Brackets, DataSource, In, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { pageOf } from '../common/dtos.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';
import {
  BloodRequest,
  LIVE_REQUEST,
  RequestResponse,
  RequestStatus,
  ResponseStatus,
  Role,
  User,
} from '../db/index.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import type { QueryUserDto } from './user.dto.js';

const { ASKED, ACCEPTED, STANDBY, CLOSED } = ResponseStatus;

@Injectable()
export class UsersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: RequestFlowService,
    private readonly audit: AuditService,
  ) {}

  async findAll(q: QueryUserDto) {
    const qb = this.dataSource.manager.createQueryBuilder(User, 'u');
    if (q.role) qb.andWhere('u.role = :role', { role: q.role });
    if (q.active !== undefined) {
      qb.andWhere('u.isActive = :active', { active: q.active === 'true' });
    }
    if (q.search) {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('u.name ILIKE :s')
            .orWhere('u.email ILIKE :s')
            .orWhere('u.phone LIKE :s'),
        ),
        { s: `%${q.search}%` },
      );
    }
    const found = await qb
      .orderBy('u.id', 'DESC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return pageOf(found, q);
  }

  setActive(id: number, active: boolean, reason: string, actor: AuthActor) {
    return this.dataSource.transaction((manager) =>
      this.setActiveIn(manager, id, active, reason, actor),
    );
  }

  async setActiveIn(
    manager: EntityManager,
    id: number,
    active: boolean,
    reason: string,
    actor: AuthActor,
  ) {
    if (id === actor.id) {
      throw new BadRequestException('You cannot suspend your own account');
    }
    const user = await manager.findOneBy(User, { id });
    if (!user) throw new NotFoundException('User not found');
    await manager.update(User, id, { isActive: active });
    await this.audit.log(
      manager,
      actor,
      active ? 'USER_RESTORED' : 'USER_SUSPENDED',
      'users',
      id,
      { old: { isActive: user.isActive }, new: { isActive: active, reason } },
    );
    if (!active) await this.releaseWork(manager, user, actor);
    return { id, isActive: active };
  }

  /** Nobody should wait for, or travel for, a person who was suspended. */
  private async releaseWork(
    manager: EntityManager,
    user: User,
    actor: AuthActor,
  ) {
    if (user.role === Role.REQUESTER) {
      const open = await manager.find(BloodRequest, {
        where: { requesterId: user.id, status: In(LIVE_REQUEST) },
        order: { id: 'ASC' },
      });
      for (const { id } of open) {
        const request = await this.flow.lock(manager, id);
        if (this.flow.isLive(request)) {
          await this.flow.finish(
            manager,
            request,
            RequestStatus.CANCELLED,
            actor,
          );
        }
      }
    }
    if (user.role === Role.DONOR) {
      await this.dropFromRequests(manager, user.id);
    }
  }

  /** Takes a donor out of open requests; the standby donor steps in. */
  async dropFromRequests(
    manager: EntityManager,
    donorId: number,
    requesterId?: number,
  ) {
    const open = await manager.find(RequestResponse, {
      where: {
        donorId,
        status: In([ASKED, ACCEPTED, STANDBY]),
        ...(requesterId && { request: { requesterId } }),
      },
      order: { requestId: 'ASC' },
    });
    for (const { id, requestId } of open) {
      const request = await this.flow.lock(manager, requestId);
      const response = await manager.findOneByOrFail(RequestResponse, { id });
      if ([ASKED, ACCEPTED, STANDBY].includes(response.status)) {
        await this.flow.dropDonor(manager, request, response, CLOSED);
      }
    }
  }
}
