import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { pageOf } from '../common/dtos.js';
import { AuditLog } from '../db/index.js';
import type { QueryAuditDto } from './dtos/query-audit.dto.js';

/** Who did it. The system itself has no id. */
export interface AuditActor {
  id: number | null;
  ip?: string;
}
export const SYSTEM: AuditActor = { id: null };

@Injectable()
export class AuditService {
  constructor(private readonly dataSource: DataSource) {}

  /** Written in the same transaction as the change, so neither exists without the other. */
  async log(
    manager: EntityManager,
    actor: AuditActor,
    action: string,
    entity: string,
    entityId: number | null,
    values: {
      old?: Record<string, unknown>;
      new?: Record<string, unknown>;
    } = {},
  ): Promise<void> {
    await manager.save(
      manager.create(AuditLog, {
        userId: actor.id,
        action,
        entity,
        entityId,
        oldValues: values.old ?? null,
        newValues: values.new ?? null,
        ip: actor.ip ?? null,
      }),
    );
  }

  async find(q: QueryAuditDto) {
    const qb = this.dataSource.manager.createQueryBuilder(AuditLog, 'a');
    if (q.userId) qb.andWhere('a.userId = :userId', { userId: q.userId });
    if (q.action) qb.andWhere('a.action = :action', { action: q.action });
    if (q.entity) qb.andWhere('a.entity = :entity', { entity: q.entity });
    if (q.from) qb.andWhere('a.createdAt >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.createdAt <= :to', { to: q.to });
    const found = await qb
      .orderBy('a.id', 'DESC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return pageOf(found, q);
  }
}
