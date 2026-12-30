import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { FindOptionsWhere } from 'typeorm';
import { BloodInventory, InventoryThreshold, Role } from '../db/index.js';
import {
  assertHospitalAccess,
  type AuthActor,
  type HospitalActor,
} from '../common/utils/hospital-scope.js';
import { StockService } from './stock.service.js';
import { CreateInventoryDto } from './dtos/create-inventory.dto.js';
import { AdjustInventoryDto } from './dtos/adjust-inventory.dto.js';
import { QueryInventoryDto } from './dtos/query-inventory.dto.js';
import { AuditService } from '../audit-logs/audit.service.js';
import { dbErrorCode } from '../common/utils/db-error.js';

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(BloodInventory)
    private readonly inventoryRepo: Repository<BloodInventory>,
    private readonly dataSource: DataSource,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  async findAll(q: QueryInventoryDto) {
    const where: FindOptionsWhere<BloodInventory> = {};
    if (q.hospitalId !== undefined) where.hospitalId = q.hospitalId;
    if (q.bloodGroup) where.bloodGroup = q.bloodGroup;
    if (q.componentType) where.componentType = q.componentType;

    const [items, total] = await this.inventoryRepo.findAndCount({
      where,
      order: { id: 'DESC' },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });

    return {
      data: items,
      meta: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.ceil(total / q.limit),
      },
    };
  }

  async findOne(id: number): Promise<BloodInventory> {
    const row = await this.inventoryRepo.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException('Inventory row not found');
    }
    return row;
  }

  async create(dto: CreateInventoryDto, actor: AuthActor) {
    const hospitalId = assertHospitalAccess(actor, dto.hospitalId);

    return this.dataSource.transaction(async (manager) => {
      const exists = await manager.findOne(BloodInventory, {
        where: {
          hospitalId,
          bloodGroup: dto.bloodGroup,
          componentType: dto.componentType,
        },
      });
      if (exists) {
        throw new ConflictException(
          'Inventory already exists for this hospital, blood group and component',
        );
      }

      const row = await manager.save(
        manager.create(BloodInventory, {
          hospitalId,
          bloodGroup: dto.bloodGroup,
          componentType: dto.componentType,
          unitsAvailable: 0,
        }),
      );

      if (dto.unitsAvailable > 0) {
        await this.stock.change(manager, row, dto.unitsAvailable, {
          reason: 'INITIAL_STOCK',
          referenceType: 'INVENTORY',
          referenceId: row.id,
        });
      }
      await this.audit.log(
        manager,
        actor,
        'STOCK_ADDED',
        'blood_inventory',
        row.id,
        { new: { units: dto.unitsAvailable } },
      );
      return row;
    });
  }

  async adjust(id: number, dto: AdjustInventoryDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const row = await manager.findOne(BloodInventory, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!row) {
        throw new NotFoundException('Inventory row not found');
      }
      assertHospitalAccess(actor, row.hospitalId);

      const before = row.unitsAvailable;
      await this.stock.change(manager, row, dto.delta, {
        reason: dto.reason,
        referenceType: 'ADJUSTMENT',
        referenceId: row.id,
      });
      await this.audit.log(
        manager,
        actor,
        'STOCK_ADJUSTED',
        'blood_inventory',
        row.id,
        {
          old: { units: before },
          new: { units: row.unitsAvailable, reason: dto.reason },
        },
      );
      return row;
    });
  }

  async remove(id: number, actor: HospitalActor): Promise<void> {
    const row = await this.findOne(id);
    assertHospitalAccess(actor, row.hospitalId);
    if (row.unitsAvailable > 0) {
      throw new ConflictException(
        'Cannot delete inventory while units are still available',
      );
    }
    try {
      await this.inventoryRepo.remove(row);
    } catch (e) {
      if (dbErrorCode(e) === '23503') {
        throw new ConflictException(
          'Inventory has ledger history and cannot be deleted',
        );
      }
      throw e;
    }
  }

  async lowStock(actor: HospitalActor, hospitalId?: number) {
    const qb = this.inventoryRepo
      .createQueryBuilder('i')
      .innerJoin(
        InventoryThreshold,
        't',
        't.hospitalId = i.hospitalId AND t.bloodGroup = i.bloodGroup AND t.componentType = i.componentType',
      )
      .select('i.id', 'inventoryId')
      .addSelect('i.hospitalId', 'hospitalId')
      .addSelect('i.bloodGroup', 'bloodGroup')
      .addSelect('i.componentType', 'componentType')
      // Units on hold are promised to a patient, so they do not count.
      .addSelect('i.unitsAvailable - i.unitsOnHold', 'freeUnits')
      .addSelect('t.minUnits', 'minUnits')
      .where('i.unitsAvailable - i.unitsOnHold < t.minUnits')
      .orderBy('i.id', 'ASC');

    if (actor.role === Role.ADMIN) {
      if (hospitalId !== undefined) {
        qb.andWhere('i.hospitalId = :hospitalId', { hospitalId });
      }
    } else {
      qb.andWhere('i.hospitalId = :hospitalId', {
        hospitalId: assertHospitalAccess(actor, hospitalId),
      });
    }

    const rows = await qb.getRawMany<{
      inventoryId: number;
      hospitalId: number;
      bloodGroup: string;
      componentType: string;
      freeUnits: number;
      minUnits: number;
    }>();
    return rows.map((r) => ({ ...r, shortage: r.minUnits - r.freeUnits }));
  }
}
