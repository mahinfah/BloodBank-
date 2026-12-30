import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { pageOf } from '../common/dtos.js';
import {
  assertHospitalAccess,
  type AuthActor,
} from '../common/utils/hospital-scope.js';
import { BloodInventory, HoldStatus, Role, StockHold } from '../db/index.js';
import { StockService } from '../inventory/stock.service.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { StockSearchService } from '../matching/stock-search.service.js';
import type { QueryHoldDto } from './query-hold.dto.js';

@Injectable()
export class StockHoldsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: RequestFlowService,
    private readonly stock: StockService,
    private readonly stockSearch: StockSearchService,
    private readonly audit: AuditService,
  ) {}

  async findAll(actor: AuthActor, q: QueryHoldDto) {
    const hospitalId = actor.role === Role.ADMIN ? undefined : actor.hospitalId;
    const found = await this.dataSource.getRepository(StockHold).findAndCount({
      where: {
        status: q.status ?? HoldStatus.ACTIVE,
        ...(hospitalId && { inventory: { hospitalId } }),
      },
      relations: { inventory: true },
      order: { expiresAt: 'ASC' },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return pageOf(found, q);
  }

  /** Stock, hold, history and request change together or not at all. */
  handOver(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const { request, hold } = await this.lockHold(manager, id, actor);
      const inv = await manager.findOneOrFail(BloodInventory, {
        where: { id: hold.inventoryId },
        lock: { mode: 'pessimistic_write' },
      });
      await this.stock.issueHeld(manager, inv, hold.units, {
        reason: 'HAND_OVER',
        referenceType: 'BLOOD_REQUEST',
        referenceId: request.id,
      });
      hold.status = HoldStatus.HANDED_OVER;
      hold.endedAt = new Date();
      await manager.save(hold);
      await this.audit.log(
        manager,
        actor,
        'HOLD_HANDED_OVER',
        'stock_holds',
        id,
        {
          new: { requestId: request.id, units: hold.units },
        },
      );
      await this.flow.settle(manager, request);
      return { id, status: hold.status, requestStage: request.status };
    });
  }

  /** Frees the units early, for example when the unit failed a check. */
  release(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const { request, hold } = await this.lockHold(manager, id, actor);
      await this.stockSearch.freeHolds(
        manager,
        request.id,
        HoldStatus.RELEASED,
        hold.id,
      );
      await this.audit.log(manager, actor, 'HOLD_RELEASED', 'stock_holds', id, {
        new: { requestId: request.id, units: hold.units },
      });
      await this.flow.search(manager, request);
      return { id, status: HoldStatus.RELEASED, requestStage: request.status };
    });
  }

  private async lockHold(manager: EntityManager, id: number, actor: AuthActor) {
    const found = await manager.findOne(StockHold, {
      where: { id },
      relations: { inventory: true },
    });
    if (!found) throw new NotFoundException('Hold not found');
    // Only the hospital that owns the units may move them.
    assertHospitalAccess(actor, found.inventory.hospitalId);
    const request = await this.flow.lock(manager, found.requestId);
    // Read again: it may have ended while we waited for the lock.
    const hold = await manager.findOneByOrFail(StockHold, { id });
    if (hold.status !== HoldStatus.ACTIVE) {
      throw new ConflictException(`This hold is already ${hold.status}`);
    }
    return { request, hold };
  }
}
