import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { BloodInventory, InventoryThreshold, LedgerType } from '../db/index.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { recordLedger } from './ledger.helper.js';

export interface LedgerNote {
  reason: string;
  referenceType: string;
  referenceId: number;
}

export const freeUnits = (inv: BloodInventory) =>
  inv.unitsAvailable - inv.unitsOnHold;

/**
 * The only place that changes stock numbers.
 * The caller must hold a row lock on `inv` (SELECT ... FOR UPDATE).
 */
@Injectable()
export class StockService {
  constructor(private readonly notifications: NotificationsService) {}

  /** Adds units, or takes free units out. Units on hold for a patient cannot be taken. */
  async change(
    manager: EntityManager,
    inv: BloodInventory,
    delta: number,
    note: LedgerNote,
  ) {
    const before = freeUnits(inv);
    if (before + delta < 0) {
      throw new ConflictException(
        `Only ${before} free units (${inv.unitsOnHold} are on hold)`,
      );
    }
    inv.unitsAvailable += delta;
    await this.save(manager, inv, before);
    await this.ledger(manager, inv, delta, note);
  }

  async hold(manager: EntityManager, inv: BloodInventory, units: number) {
    const before = freeUnits(inv);
    if (units > before) throw new ConflictException('Not enough free units');
    inv.unitsOnHold += units;
    await this.save(manager, inv, before);
  }

  async unhold(manager: EntityManager, inv: BloodInventory, units: number) {
    const before = freeUnits(inv);
    inv.unitsOnHold -= units;
    await this.save(manager, inv, before);
  }

  /** Held units leave the hospital with the patient. */
  async issueHeld(
    manager: EntityManager,
    inv: BloodInventory,
    units: number,
    note: LedgerNote,
  ) {
    const before = freeUnits(inv);
    inv.unitsOnHold -= units;
    inv.unitsAvailable -= units;
    await this.save(manager, inv, before);
    await this.ledger(manager, inv, -units, note);
  }

  private ledger(
    manager: EntityManager,
    inv: BloodInventory,
    delta: number,
    n: LedgerNote,
  ) {
    return recordLedger(
      manager,
      inv.id,
      delta > 0 ? LedgerType.IN : LedgerType.OUT,
      Math.abs(delta),
      n.reason,
      n.referenceType,
      n.referenceId,
    );
  }

  private async save(
    manager: EntityManager,
    inv: BloodInventory,
    freeBefore: number,
  ) {
    await manager.save(inv);
    const free = freeUnits(inv);
    if (free >= freeBefore) return;

    // One alert at the moment stock drops below the minimum, not one per unit after it.
    const minimum = await manager.findOne(InventoryThreshold, {
      where: {
        hospitalId: inv.hospitalId,
        bloodGroup: inv.bloodGroup,
        componentType: inv.componentType,
      },
    });
    if (!minimum || freeBefore < minimum.minUnits || free >= minimum.minUnits) {
      return;
    }
    await this.notifications.notifyStaff(manager, inv.hospitalId, {
      key: `low-stock:${inv.id}:${Date.now()}`,
      title: `Low stock: ${inv.bloodGroup}`,
      body: `${free} free units of ${inv.bloodGroup} ${inv.componentType} are left. The minimum is ${minimum.minUnits}.`,
    });
  }
}
