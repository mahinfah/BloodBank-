import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { pageOf } from '../common/dtos.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';
import { firstName } from '../common/utils/phone.js';
import {
  AbuseReport,
  Block,
  ReportStatus,
  RequestResponse,
  Role,
} from '../db/index.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { UsersService } from '../users/users.service.js';
import type {
  CreateReportDto,
  OtherPersonDto,
  QueryReportDto,
  ResolveReportDto,
} from './safety.dto.js';

@Injectable()
export class SafetyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  report(dto: CreateReportDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const target = await this.otherPerson(manager, dto, actor);
      const report = await manager.save(
        manager.create(AbuseReport, {
          reporterId: actor.id,
          targetUserId: target,
          requestId: dto.requestId,
          reason: dto.reason,
          details: dto.details ?? null,
        }),
      );
      await this.notifications.notifyAdmins(manager, {
        key: `report:${report.id}`,
        title: 'New abuse report',
        body: `Report ${report.id} (${report.reason}) is waiting for a decision.`,
      });
      return { id: report.id, status: report.status };
    });
  }

  async reports(q: QueryReportDto) {
    const found = await this.dataSource
      .getRepository(AbuseReport)
      .findAndCount({
        where: { ...(q.status && { status: q.status }) },
        relations: { reporter: true, targetUser: true },
        order: { id: 'DESC' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      });
    return pageOf(found, q);
  }

  /** Records the admin who is signed in, and can suspend the account in the same step. */
  resolve(id: number, dto: ResolveReportDto, actor: AuthActor) {
    if (dto.suspend && dto.status !== ReportStatus.ACTION_TAKEN) {
      throw new BadRequestException('A dismissed report cannot suspend anyone');
    }
    return this.dataSource.transaction(async (manager) => {
      const report = await manager.findOne(AbuseReport, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!report) throw new NotFoundException('Report not found');
      if (
        report.status === ReportStatus.ACTION_TAKEN ||
        report.status === ReportStatus.DISMISSED
      ) {
        throw new ConflictException('This report is already closed');
      }
      report.status = dto.status;
      report.resolutionNote = dto.resolutionNote;
      report.resolvedById = actor.id;
      await manager.save(report);
      await this.audit.log(
        manager,
        actor,
        'REPORT_RESOLVED',
        'abuse_reports',
        id,
        {
          new: { status: dto.status, suspend: dto.suspend ?? false },
        },
      );
      if (dto.suspend) {
        await this.users.setActiveIn(
          manager,
          report.targetUserId,
          false,
          `Report ${id}: ${dto.resolutionNote}`,
          actor,
        );
      }
      return report;
    });
  }

  block(dto: OtherPersonDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const other = await this.otherPerson(manager, dto, actor);
      const block = await manager.save(
        manager.create(Block, { blockerId: actor.id, blockedId: other }),
      );
      const [donorId, requesterId] =
        actor.role === Role.DONOR ? [actor.id, other] : [other, actor.id];
      // Also ends anything the two people still share, not only future matches.
      await this.users.dropFromRequests(manager, donorId, requesterId);
      return { id: block.id };
    });
  }

  async myBlocks(userId: number) {
    const rows = await this.dataSource.manager.find(Block, {
      where: { blockerId: userId },
      relations: { blocked: true },
      order: { id: 'DESC' },
    });
    return rows.map((b) => ({
      id: b.id,
      firstName: firstName(b.blocked.name),
      createdAt: b.createdAt,
    }));
  }

  async unblock(id: number, userId: number) {
    const { affected } = await this.dataSource.manager.delete(Block, {
      id,
      blockerId: userId,
    });
    if (!affected) throw new NotFoundException('Block not found');
  }

  private async otherPerson(
    manager: EntityManager,
    dto: OtherPersonDto,
    actor: AuthActor,
  ): Promise<number> {
    if (actor.role === Role.REQUESTER && !dto.responseId) {
      throw new BadRequestException('responseId is required');
    }
    const shared = await manager.findOne(RequestResponse, {
      where:
        actor.role === Role.DONOR
          ? { requestId: dto.requestId, donorId: actor.id }
          : {
              id: dto.responseId,
              requestId: dto.requestId,
              request: { requesterId: actor.id },
            },
      relations: { request: true },
    });
    if (!shared) throw new NotFoundException('Request not found');
    return actor.role === Role.DONOR
      ? shared.request.requesterId
      : shared.donorId;
  }
}
