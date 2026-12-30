import { Injectable } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import { minutesFrom } from '../common/utils/dates.js';
import {
  BloodInventory,
  BloodRequest,
  Hospital,
  HoldStatus,
  StockHold,
} from '../db/index.js';
import { freeUnits, StockService } from '../inventory/stock.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { Rules } from '../settings/rules.js';
import { compatibleGroups } from './compatibility.js';

/** Stock first: reserves units that already exist before any donor is asked. */
@Injectable()
export class StockSearchService {
  constructor(
    private readonly stock: StockService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Holds up to `wanted` units and returns how many were held.
   * Own hospital first, then the nearest verified hospitals; exact group before compatible ones.
   */
  async holdUnits(
    manager: EntityManager,
    request: BloodRequest,
    wanted: number,
    rules: Rules,
  ): Promise<number> {
    const groups = compatibleGroups(request.bloodGroup, request.componentType);
    // A row this request already held and lost is skipped, or the same units
    // would be locked again and again without anyone collecting them.
    const rows: { id: number; own: boolean; km: number }[] =
      await manager.query(
        `SELECT i.id, i.hospital_id = $1 AS own,
                COALESCE(ST_Distance(h.location, me.location) / 1000, 0) AS km
           FROM blood_inventory i
           JOIN hospitals h ON h.id = i.hospital_id AND h.is_verified
           JOIN hospitals me ON me.id = $1
          WHERE i.component_type = $2::component_type_enum
            AND i.blood_group = ANY($3::blood_group_enum[])
            AND i.units_available > i.units_on_hold
            AND (i.hospital_id = $1
                 OR ST_DWithin(h.location, me.location, $4::float8 * 1000))
            AND NOT EXISTS (SELECT 1 FROM stock_holds s
                             WHERE s.request_id = $5 AND s.inventory_id = i.id
                               AND s.status <> 'HANDED_OVER')`,
        [
          request.hospitalId,
          request.componentType,
          groups,
          rules.stock_search_radius_km,
          request.id,
        ],
      );
    if (!rows.length) return 0;

    // Always locked in id order, so two searches can never wait for each other.
    const locked = await manager.find(BloodInventory, {
      where: { id: In(rows.map((r) => r.id)) },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const place = new Map(rows.map((r) => [r.id, r]));
    locked.sort((a, b) => {
      const [x, y] = [place.get(a.id)!, place.get(b.id)!];
      return (
        Number(y.own) - Number(x.own) ||
        groups.indexOf(a.bloodGroup) - groups.indexOf(b.bloodGroup) ||
        x.km - y.km
      );
    });

    let left = wanted;
    const expiresAt = minutesFrom(new Date(), rules.stock_hold_minutes);
    for (const inv of locked) {
      const units = Math.min(left, freeUnits(inv));
      if (units <= 0) continue;
      await this.stock.hold(manager, inv, units);
      const hold = await manager.save(
        manager.create(StockHold, {
          requestId: request.id,
          inventoryId: inv.id,
          units,
          expiresAt,
        }),
      );
      const hospital = await manager.findOneByOrFail(Hospital, {
        id: inv.hospitalId,
      });
      await this.notifications.notifyStaff(manager, inv.hospitalId, {
        key: `hold:${hold.id}`,
        title: `${units} units of ${inv.bloodGroup} are reserved`,
        body: `Request ${request.id} has a hold on ${units} units of ${inv.bloodGroup} ${inv.componentType}. Hand them over before the hold ends.`,
      });
      await this.notifications.notify(manager, [request.requesterId], {
        key: `hold:${hold.id}`,
        title: 'Blood is reserved for your request',
        body: `${hospital.name} is holding ${units} units for request ${request.id}. Please contact the hospital before the hold ends.`,
      });
      left -= units;
      if (left === 0) break;
    }
    return wanted - left;
  }

  /** Frees every active hold of a request. The request row must already be locked. */
  async freeHolds(
    manager: EntityManager,
    requestId: number,
    status: HoldStatus.RELEASED | HoldStatus.EXPIRED,
    onlyHoldId?: number,
  ) {
    const holds = await manager.find(StockHold, {
      where: {
        requestId,
        status: HoldStatus.ACTIVE,
        ...(onlyHoldId && { id: onlyHoldId }),
      },
      order: { inventoryId: 'ASC' },
    });
    for (const hold of holds) {
      const inv = await manager.findOneOrFail(BloodInventory, {
        where: { id: hold.inventoryId },
        lock: { mode: 'pessimistic_write' },
      });
      await this.stock.unhold(manager, inv, hold.units);
      hold.status = status;
      hold.endedAt = new Date();
      await manager.save(hold);
    }
    return holds.length;
  }
}
