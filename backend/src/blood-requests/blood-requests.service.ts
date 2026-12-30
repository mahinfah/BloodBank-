import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { assertPhoneVerified } from '../auth/phone.service.js';
import { pageOf } from '../common/dtos.js';
import { minutesFrom } from '../common/utils/dates.js';
import {
  assertHospitalAccess,
  type AuthActor,
} from '../common/utils/hospital-scope.js';
import { firstName } from '../common/utils/phone.js';
import {
  BloodRequest,
  Hospital,
  HoldStatus,
  Patient,
  RequestNote,
  RequestResponse,
  RequestStatus,
  ResponseStatus,
  Role,
  StockHold,
  Urgency,
} from '../db/index.js';
import { assertBothAgreed } from '../donors/donor-requests.service.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type {
  CreateBloodRequestDto,
  QueryBloodRequestDto,
  RejectRequestDto,
  UpdateBloodRequestDto,
  VerifyRequestDto,
} from './dtos/blood-request.dto.js';

export type NewRequest = Pick<
  BloodRequest,
  | 'requesterId'
  | 'patientId'
  | 'hospitalId'
  | 'bloodGroup'
  | 'componentType'
  | 'unitsNeeded'
  | 'urgency'
  | 'neededBy'
  | 'contactConsent'
> & { note?: string | null; circleId?: number };

@Injectable()
export class BloodRequestsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: RequestFlowService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  create(dto: CreateBloodRequestDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      await assertPhoneVerified(manager, actor.id);
      await this.assertRequestable(manager, actor.id, dto);
      if (dto.neededBy <= new Date()) {
        throw new BadRequestException('neededBy must be in the future');
      }
      return this.open(manager, {
        requesterId: actor.id,
        patientId: dto.patientId,
        hospitalId: dto.hospitalId,
        bloodGroup: dto.bloodGroup,
        componentType: dto.componentType,
        unitsNeeded: dto.unitsNeeded,
        urgency: dto.urgency ?? Urgency.NORMAL,
        neededBy: dto.neededBy,
        note: dto.note ?? null,
        contactConsent: dto.shareContact ?? false,
      });
    });
  }

  /** Shared with donor circles: the patient is yours, the hospital is verified, units are sensible. */
  async assertRequestable(
    manager: EntityManager,
    requesterId: number,
    dto: { patientId: number; hospitalId: number; unitsNeeded: number },
  ) {
    if (
      !(await manager.existsBy(Patient, { id: dto.patientId, requesterId }))
    ) {
      throw new NotFoundException('Patient not found');
    }
    if (
      !(await manager.existsBy(Hospital, {
        id: dto.hospitalId,
        isVerified: true,
      }))
    ) {
      throw new NotFoundException('Verified hospital not found');
    }
    const { request_max_units } = await this.settings.rules(manager);
    if (dto.unitsNeeded > request_max_units) {
      throw new BadRequestException(
        `One request can ask for at most ${request_max_units} units`,
      );
    }
  }

  /** Every request starts by waiting for the hospital, also those made by a circle. */
  async open(manager: EntityManager, data: NewRequest): Promise<BloodRequest> {
    const request = await manager.save(
      manager.create(BloodRequest, {
        ...data,
        status: RequestStatus.PENDING_VERIFICATION,
      }),
    );
    await this.notifications.notifyStaff(manager, request.hospitalId, {
      key: `verify:${request.id}`,
      title: `${request.urgency === Urgency.CRITICAL ? 'CRITICAL: ' : ''}New blood request ${request.id}`,
      body: `${request.unitsNeeded} units of ${request.bloodGroup} ${request.componentType} are asked for. Please approve or reject it.`,
    });
    return request;
  }

  /** Requesters see their own, staff see their hospital's, admins see all. Most urgent first. */
  async findAll(actor: AuthActor, q: QueryBloodRequestDto) {
    const qb = this.dataSource.manager
      .createQueryBuilder(BloodRequest, 'r')
      .innerJoinAndSelect('r.patient', 'patient')
      .innerJoinAndSelect('r.hospital', 'hospital');
    if (actor.role === Role.REQUESTER) {
      qb.andWhere('r.requesterId = :id', { id: actor.id });
    } else if (actor.role === Role.HOSPITAL_STAFF) {
      qb.andWhere('r.hospitalId = :id', { id: actor.hospitalId });
    }
    if (q.status) qb.andWhere('r.status = :status', { status: q.status });
    if (q.bloodGroup) {
      qb.andWhere('r.bloodGroup = :group', { group: q.bloodGroup });
    }
    if (q.urgency) qb.andWhere('r.urgency = :urgency', { urgency: q.urgency });
    // The urgency type is stored in the order NORMAL, URGENT, CRITICAL.
    const found = await qb
      .orderBy('r.urgency', 'DESC')
      .addOrderBy('r.neededBy', 'ASC')
      .skip((q.page - 1) * q.limit)
      .take(q.limit)
      .getManyAndCount();
    return pageOf(found, q);
  }

  async findOne(id: number, actor: AuthActor) {
    const request = await this.dataSource.manager.findOne(BloodRequest, {
      where: { id },
      relations: { patient: true, hospital: true },
    });
    this.assertVisible(request, actor);
    return request;
  }

  async update(id: number, dto: UpdateBloodRequestDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const request = await this.lockOwn(manager, id, actor);
      if (dto.note !== undefined) request.note = dto.note;
      if (dto.shareContact !== undefined) {
        request.contactConsent = dto.shareContact;
      }
      return manager.save(request);
    });
  }

  /** Stage and units covered. Donors appear by first name only. */
  async progress(id: number, actor: AuthActor) {
    const manager = this.dataSource.manager;
    const request = await manager.findOneBy(BloodRequest, { id });
    this.assertVisible(request, actor);
    const [coverage, donors, asked, holds] = await Promise.all([
      this.flow.coverage(manager, request),
      manager.find(RequestResponse, {
        where: {
          requestId: id,
          status: In([
            ResponseStatus.ACCEPTED,
            ResponseStatus.STANDBY,
            ResponseStatus.DONATED,
          ]),
        },
        relations: { donor: true },
        order: { respondedAt: 'ASC' },
      }),
      manager.countBy(RequestResponse, { requestId: id }),
      manager.find(StockHold, {
        where: {
          requestId: id,
          status: In([HoldStatus.ACTIVE, HoldStatus.HANDED_OVER]),
        },
        relations: { inventory: { hospital: true } },
      }),
    ]);
    return {
      id,
      stage: request.status,
      unitsNeeded: request.unitsNeeded,
      unitsCovered: coverage.covered,
      unitsReserved: coverage.held,
      round: request.currentRound,
      donorsAsked: asked,
      donors: donors.map((d) => ({
        responseId: d.id,
        firstName: firstName(d.donor.name),
        status: d.status,
        eta: d.eta,
        numberShared:
          d.status === ResponseStatus.ACCEPTED &&
          d.contactConsent &&
          request.contactConsent,
      })),
      holds: holds.map((h) => ({
        hospital: h.inventory.hospital.name,
        bloodGroup: h.inventory.bloodGroup,
        units: h.units,
        status: h.status,
        expiresAt: h.expiresAt,
      })),
    };
  }

  /** The donor's number, only after both sides agreed. Every view is logged. */
  donorContact(id: number, responseId: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const response = await manager.findOne(RequestResponse, {
        where: {
          id: responseId,
          requestId: id,
          request: { requesterId: actor.id },
        },
        relations: { request: true, donor: true },
      });
      if (!response) throw new NotFoundException('Donor not found');
      assertBothAgreed(response, this.flow.isLive(response.request));
      await this.audit.log(
        manager,
        actor,
        'CONTACT_VIEWED',
        'request_responses',
        response.id,
      );
      return {
        name: firstName(response.donor.name),
        phone: response.donor.phone,
      };
    });
  }

  cancel(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const request = await this.lockOwn(manager, id, actor);
      await this.flow.finish(manager, request, RequestStatus.CANCELLED, actor);
      return { id, stage: request.status };
    });
  }

  /** Approval starts the search at once: stock first, then donors. */
  verify(id: number, dto: VerifyRequestDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const request = await this.lockPending(manager, id, actor);
      if (request.neededBy <= new Date()) {
        throw new ConflictException(
          'The time limit of this request has passed',
        );
      }
      if (actor.role === Role.ADMIN) {
        await this.assertAdminBackup(manager, request, dto);
      }
      const hospital = await manager.findOneByOrFail(Hospital, {
        id: request.hospitalId,
      });
      if (!hospital.isVerified) {
        throw new ConflictException('Hospital is not verified');
      }
      request.verifiedById = actor.id;
      await this.flow.move(manager, request, RequestStatus.OPEN, null, actor);
      await this.audit.log(
        manager,
        actor,
        'REQUEST_APPROVED',
        'blood_requests',
        id,
        { new: { by: actor.role, reason: dto.reason ?? null } },
      );
      await this.flow.search(manager, request);
      return { id, stage: request.status };
    });
  }

  reject(id: number, dto: RejectRequestDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const request = await this.lockPending(manager, id, actor);
      await manager.save(
        manager.create(RequestNote, {
          requestId: id,
          authorId: actor.id,
          message: dto.reason,
        }),
      );
      await this.audit.log(
        manager,
        actor,
        'REQUEST_REJECTED',
        'blood_requests',
        id,
        { new: { by: actor.role, reason: dto.reason } },
      );
      await this.flow.finish(manager, request, RequestStatus.CANCELLED, actor);
      return { id, stage: request.status };
    });
  }

  assertVisible(
    request: BloodRequest | null,
    actor: AuthActor,
  ): asserts request is BloodRequest {
    const visible =
      request &&
      (actor.role === Role.ADMIN ||
        (actor.role === Role.REQUESTER && request.requesterId === actor.id) ||
        (actor.role === Role.HOSPITAL_STAFF &&
          request.hospitalId === actor.hospitalId));
    if (!visible) throw new NotFoundException('Request not found');
  }

  /** Admins are a backup: only for critical requests that staff left unanswered. */
  private async assertAdminBackup(
    manager: EntityManager,
    request: BloodRequest,
    dto: VerifyRequestDto,
  ) {
    const rules = await this.settings.rules(manager);
    const from = minutesFrom(request.createdAt, rules.critical_admin_minutes);
    if (request.urgency !== Urgency.CRITICAL || from > new Date()) {
      throw new ForbiddenException(
        `Admins can approve only critical requests that staff have not answered for ${rules.critical_admin_minutes} minutes`,
      );
    }
    if (!dto.reason) {
      throw new BadRequestException('Give a reason. It is saved in the log');
    }
  }

  private async lockPending(
    manager: EntityManager,
    id: number,
    actor: AuthActor,
  ) {
    const request = await this.flow.lock(manager, id);
    assertHospitalAccess(actor, request.hospitalId);
    if (request.status !== RequestStatus.PENDING_VERIFICATION) {
      throw new ConflictException(`Request is already ${request.status}`);
    }
    return request;
  }

  private async lockOwn(manager: EntityManager, id: number, actor: AuthActor) {
    if (
      !(await manager.existsBy(BloodRequest, { id, requesterId: actor.id }))
    ) {
      throw new NotFoundException('Request not found');
    }
    const request = await this.flow.lock(manager, id);
    if (!this.flow.isLive(request)) {
      throw new ConflictException(`Request is already ${request.status}`);
    }
    return request;
  }
}
