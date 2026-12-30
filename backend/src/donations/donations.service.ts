import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { EntityManager, FindOptionsWhere } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { dhakaDate } from '../common/utils/dates.js';
import {
  assertHospitalAccess,
  type AuthActor,
  type HospitalActor,
} from '../common/utils/hospital-scope.js';
import {
  BloodGroup,
  BloodInventory,
  BloodRequest,
  ComponentType,
  Donation,
  DonationCamp,
  DonorProfile,
  InventoryTransaction,
  LedgerType,
  RequestResponse,
  RequestStatus,
  ResponseStatus,
  Role,
} from '../db/index.js';
import { EligibilityService } from '../donors/eligibility.service.js';
import { StockService } from '../inventory/stock.service.js';
import { compatibleGroups } from '../matching/compatibility.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { RecordDonationDto } from './dtos/record-donation.dto.js';
import { UpdateDonationDto } from './dtos/update-donation.dto.js';
import { QueryDonationDto } from './dtos/query-donation.dto.js';

@Injectable()
export class DonationsService {
  constructor(
    @InjectRepository(Donation)
    private readonly donationRepo: Repository<Donation>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly eligibility: EligibilityService,
    private readonly stock: StockService,
    private readonly flow: RequestFlowService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Records a donation. Donor, stock, stock history and request change together or not at all.
   * Lock order: request, donor profile, stock.
   */
  recordDonation(dto: RecordDonationDto, actor: AuthActor) {
    const hospitalId = assertHospitalAccess(actor, dto.hospitalId);
    return this.dataSource.transaction(async (manager) => {
      const request =
        dto.requestId === undefined
          ? null
          : await this.lockRequest(manager, dto.requestId, hospitalId);
      const profile = await manager.findOne(DonorProfile, {
        where: { userId: dto.donorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!profile) throw new NotFoundException('Donor not found');
      await this.eligibility.assertEligible(profile, new Date(), manager);
      if (dto.campId !== undefined) {
        await this.assertCamp(manager, hospitalId, dto.campId);
      }

      let response: RequestResponse | null = null;
      let unitsForRequest = 0;
      if (request) {
        this.assertSuits(request, profile, dto);
        const promise = await manager.findOneBy(RequestResponse, {
          requestId: request.id,
          donorId: dto.donorId,
        });
        // Someone the family brought can also donate, so a promise is not required.
        if (
          promise &&
          [ResponseStatus.ACCEPTED, ResponseStatus.STANDBY].includes(
            promise.status,
          )
        ) {
          response = promise;
        }
        const { neededFromDonors } = await this.flow.coverage(manager, request);
        unitsForRequest = Math.min(dto.units, neededFromDonors);
      }

      const now = new Date();
      const donation = await manager.save(
        manager.create(Donation, {
          donorId: dto.donorId,
          hospitalId,
          requestId: request?.id ?? null,
          responseId: response?.id ?? null,
          campId: dto.campId ?? null,
          units: dto.units,
          unitsForRequest,
          notes: dto.notes ?? null,
          donatedAt: now,
        }),
      );
      // The waiting period starts today.
      await manager.update(DonorProfile, profile.id, {
        lastDonationDate: dhakaDate(now),
      });

      const inv = await this.lockStock(
        manager,
        hospitalId,
        profile.bloodGroup,
        dto.componentType,
      );
      const note = { referenceType: 'DONATION', referenceId: donation.id };
      await this.stock.change(manager, inv, dto.units, {
        ...note,
        reason: 'DONATION',
      });
      if (unitsForRequest > 0) {
        await this.stock.change(manager, inv, -unitsForRequest, {
          ...note,
          reason: 'GIVEN_TO_REQUEST',
        });
      }
      if (response) {
        response.status = ResponseStatus.DONATED;
        await manager.save(response);
      }
      await this.audit.log(
        manager,
        actor,
        'DONATION_RECORDED',
        'donations',
        donation.id,
        { new: { units: dto.units, requestId: request?.id ?? null } },
      );
      if (request) await this.flow.settle(manager, request);
      return donation;
    });
  }

  async findAll(actor: HospitalActor, q: QueryDonationDto) {
    const where: FindOptionsWhere<Donation> = {};
    if (actor.role === Role.ADMIN) {
      if (q.hospitalId !== undefined) where.hospitalId = q.hospitalId;
    } else {
      where.hospitalId = assertHospitalAccess(actor, q.hospitalId);
    }
    if (q.donorId !== undefined) where.donorId = q.donorId;
    if (q.campId !== undefined) where.campId = q.campId;

    const [items, total] = await this.donationRepo.findAndCount({
      where,
      order: { donatedAt: 'DESC' },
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

  async findOne(id: number, actor: HospitalActor): Promise<Donation> {
    const row = await this.donationRepo.findOne({ where: { id } });
    if (!row) {
      throw new NotFoundException('Donation not found');
    }
    assertHospitalAccess(actor, row.hospitalId);
    return row;
  }

  async update(id: number, dto: UpdateDonationDto, actor: HospitalActor) {
    const row = await this.findOne(id, actor);
    if (dto.campId !== undefined) {
      await this.assertCamp(
        this.dataSource.manager,
        row.hospitalId,
        dto.campId,
      );
      row.campId = dto.campId;
    }
    if (dto.notes !== undefined) {
      row.notes = dto.notes;
    }
    return this.donationRepo.save(row);
  }

  /** Undoes a donation that was recorded by mistake, within the allowed hours. */
  voidDonation(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const found = await manager.findOneBy(Donation, { id });
      if (!found) throw new NotFoundException('Donation not found');
      assertHospitalAccess(actor, found.hospitalId);
      const request = found.requestId
        ? await this.flow.lock(manager, found.requestId)
        : null;
      await manager.findOne(DonorProfile, {
        where: { userId: found.donorId },
        lock: { mode: 'pessimistic_write' },
      });
      // Read again after the locks: another person may have voided it first.
      const donation = await manager.findOneBy(Donation, { id });
      if (!donation) throw new NotFoundException('Donation not found');

      const windowMs = Number(this.config.get('VOID_WINDOW_HOURS')) * 3_600_000;
      if (Date.now() - donation.donatedAt.getTime() > windowMs) {
        throw new ConflictException(
          'The void window for this donation has passed',
        );
      }
      if (
        request &&
        donation.unitsForRequest > 0 &&
        !this.flow.isLive(request)
      ) {
        throw new ConflictException(
          'This donation already belongs to a finished request',
        );
      }

      const entry = await manager.findOneByOrFail(InventoryTransaction, {
        referenceType: 'DONATION',
        referenceId: donation.id,
        type: LedgerType.IN,
      });
      const inv = await manager.findOneOrFail(BloodInventory, {
        where: { id: entry.inventoryId },
        lock: { mode: 'pessimistic_write' },
      });
      const note = {
        reason: 'VOID',
        referenceType: 'DONATION',
        referenceId: donation.id,
      };
      if (donation.unitsForRequest > 0) {
        await this.stock.change(manager, inv, donation.unitsForRequest, note);
      }
      await this.stock.change(manager, inv, -donation.units, note);

      await manager.remove(donation);
      const latest = await manager.findOne(Donation, {
        where: { donorId: found.donorId },
        order: { donatedAt: 'DESC' },
      });
      await manager.update(
        DonorProfile,
        { userId: found.donorId },
        { lastDonationDate: latest ? dhakaDate(latest.donatedAt) : null },
      );
      await this.audit.log(manager, actor, 'DONATION_VOIDED', 'donations', id, {
        old: { units: found.units, requestId: found.requestId },
      });

      if (request && this.flow.isLive(request)) {
        if (found.responseId) {
          // The donor is still promised to this patient.
          await manager.update(RequestResponse, found.responseId, {
            status: ResponseStatus.ACCEPTED,
          });
        }
        await this.flow.settle(manager, request);
      }
      return { message: 'Donation voided' };
    });
  }

  private async lockRequest(
    manager: EntityManager,
    id: number,
    hospitalId: number,
  ) {
    const request = await this.flow.lock(manager, id);
    if (request.hospitalId !== hospitalId) {
      throw new ConflictException('This request belongs to another hospital');
    }
    const open = [
      RequestStatus.OPEN,
      RequestStatus.SEARCHING,
      RequestStatus.MATCHED,
    ];
    if (!open.includes(request.status)) {
      throw new ConflictException(
        `Donations cannot be added while the request is ${request.status}`,
      );
    }
    return request;
  }

  private assertSuits(
    request: BloodRequest,
    profile: DonorProfile,
    dto: RecordDonationDto,
  ) {
    if (dto.componentType !== request.componentType) {
      throw new ConflictException(
        `This request needs ${request.componentType}`,
      );
    }
    const groups = compatibleGroups(request.bloodGroup, request.componentType);
    if (!groups.includes(profile.bloodGroup)) {
      throw new ConflictException(
        `${profile.bloodGroup} does not suit a ${request.bloodGroup} patient`,
      );
    }
  }

  /** Creates the stock row when this is the first unit of its kind, then locks it. */
  private async lockStock(
    manager: EntityManager,
    hospitalId: number,
    bloodGroup: BloodGroup,
    componentType: ComponentType,
  ) {
    const kind = { hospitalId, bloodGroup, componentType };
    await manager
      .createQueryBuilder()
      .insert()
      .into(BloodInventory)
      .values(kind)
      .orIgnore()
      .execute();
    return manager.findOneOrFail(BloodInventory, {
      where: kind,
      lock: { mode: 'pessimistic_write' },
    });
  }

  private async assertCamp(
    manager: EntityManager,
    hospitalId: number,
    campId: number,
  ) {
    const camp = await manager.findOneBy(DonationCamp, { id: campId });
    if (!camp) throw new NotFoundException('Camp not found');
    if (camp.hospitalId !== hospitalId) {
      throw new ConflictException('Camp belongs to another hospital');
    }
  }
}
