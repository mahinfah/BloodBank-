import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { assertPhoneVerified } from '../auth/phone.service.js';
import { pageOf, type PageDto } from '../common/dtos.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';
import { firstName } from '../common/utils/phone.js';
import {
  BloodRequest,
  DonorProfile,
  RequestResponse,
  RequestStatus,
  ResponseStatus,
} from '../db/index.js';
import { RequestFlowService } from '../matching/request-flow.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { RespondDto } from './dtos/respond.dto.js';
import { EligibilityService } from './eligibility.service.js';

/** What a donor can do with a request they were asked about. */
@Injectable()
export class DonorRequestsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: RequestFlowService,
    private readonly eligibility: EligibilityService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Never includes the patient's name or anyone's phone number. */
  async list(donorId: number, q: PageDto) {
    const [rows, total] = await this.dataSource
      .getRepository(RequestResponse)
      .findAndCount({
        where: { donorId },
        relations: { request: { hospital: true } },
        order: { id: 'DESC' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      });
    return pageOf(
      [
        rows.map((r) => ({
          requestId: r.requestId,
          myStatus: r.status,
          askedAt: r.askedAt,
          distanceKm:
            r.distanceKm === null ? null : Math.round(r.distanceKm * 10) / 10,
          bloodGroup: r.request.bloodGroup,
          componentType: r.request.componentType,
          urgency: r.request.urgency,
          neededBy: r.request.neededBy,
          stage: r.request.status,
          hospital: {
            name: r.request.hospital.name,
            address: r.request.hospital.address,
            city: r.request.hospital.city,
          },
        })),
        total,
      ],
      q,
    );
  }

  /** Accept or decline. The request row is locked, so two donors cannot take one place. */
  respond(donorId: number, requestId: number, dto: RespondDto) {
    return this.dataSource.transaction(async (manager) => {
      const { request, response } = await this.lockMine(
        manager,
        donorId,
        requestId,
      );
      if (response.status !== ResponseStatus.ASKED) {
        throw new ConflictException(
          response.status === ResponseStatus.CLOSED
            ? 'This request no longer needs a donor'
            : `You already answered: ${response.status}`,
        );
      }
      response.respondedAt = new Date();
      response.note = dto.note ?? null;

      if (!dto.accept) {
        response.status = ResponseStatus.DECLINED;
        await manager.save(response);
        await this.flow.settle(manager, request);
        return { status: response.status };
      }

      if (request.neededBy <= new Date()) {
        throw new ConflictException(
          'The time limit of this request has passed',
        );
      }
      await assertPhoneVerified(manager, donorId);
      const profile = await manager.findOne(DonorProfile, {
        where: { userId: donorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!profile)
        throw new NotFoundException('Create your donor profile first');
      await this.eligibility.assertEligible(profile, new Date(), manager);

      response.status = await this.placeFor(manager, request);
      response.eta = dto.eta ?? null;
      response.contactConsent = dto.shareContact ?? false;
      await manager.save(response);

      const name = firstName(
        (
          await manager.query('SELECT name FROM users WHERE id = $1', [donorId])
        )[0].name,
      );
      const standby = response.status === ResponseStatus.STANDBY;
      const alert = {
        key: `accepted:${response.id}`,
        title: standby ? 'A standby donor is ready' : 'A donor accepted',
        body: `${name} ${standby ? 'is on standby for' : 'will donate for'} request ${request.id}.`,
      };
      await this.notifications.notify(manager, [request.requesterId], alert);
      await this.notifications.notifyStaff(manager, request.hospitalId, alert);
      await this.flow.settle(manager, request);
      return { status: response.status };
    });
  }

  /** The standby donor takes the place in the same transaction, so no time is lost. */
  withdraw(donorId: number, requestId: number) {
    return this.dataSource.transaction(async (manager) => {
      const { request, response } = await this.lockMine(
        manager,
        donorId,
        requestId,
      );
      if (
        response.status !== ResponseStatus.ACCEPTED &&
        response.status !== ResponseStatus.STANDBY
      ) {
        throw new ConflictException('You have not accepted this request');
      }
      await this.flow.dropDonor(
        manager,
        request,
        response,
        ResponseStatus.WITHDRAWN,
      );
      return { status: ResponseStatus.WITHDRAWN };
    });
  }

  /** The requester's number, only after both sides agreed. Every view is logged. */
  contact(actor: AuthActor, requestId: number) {
    return this.dataSource.transaction(async (manager) => {
      const response = await manager.findOne(RequestResponse, {
        where: { donorId: actor.id, requestId },
        relations: { request: { requester: true } },
      });
      if (!response) throw new NotFoundException('Request not found');
      assertBothAgreed(response, this.flow.isLive(response.request));
      await this.audit.log(
        manager,
        actor,
        'CONTACT_VIEWED',
        'request_responses',
        response.id,
      );
      const { requester } = response.request;
      return { name: firstName(requester.name), phone: requester.phone };
    });
  }

  private async placeFor(manager: EntityManager, request: BloodRequest) {
    if (
      request.status !== RequestStatus.SEARCHING &&
      request.status !== RequestStatus.MATCHED
    ) {
      throw new ConflictException('This request no longer needs a donor');
    }
    const count = (status: ResponseStatus) =>
      manager.countBy(RequestResponse, { requestId: request.id, status });
    const { neededFromDonors } = await this.flow.coverage(manager, request);
    if ((await count(ResponseStatus.ACCEPTED)) < neededFromDonors) {
      return ResponseStatus.ACCEPTED;
    }
    const { standby_donors } = await this.settings.rules(manager);
    if ((await count(ResponseStatus.STANDBY)) < standby_donors) {
      return ResponseStatus.STANDBY;
    }
    throw new ConflictException('This request no longer needs a donor');
  }

  private async lockMine(
    manager: EntityManager,
    donorId: number,
    requestId: number,
  ) {
    // Check first that this donor was asked, so others learn nothing about the request.
    if (!(await manager.existsBy(RequestResponse, { requestId, donorId }))) {
      throw new NotFoundException('Request not found');
    }
    const request = await this.flow.lock(manager, requestId);
    const response = await manager.findOneByOrFail(RequestResponse, {
      requestId,
      donorId,
    });
    return { request, response };
  }
}

/** Used for both directions: donor sees requester, and requester sees donor. */
export function assertBothAgreed(response: RequestResponse, live: boolean) {
  if (!live || response.status !== ResponseStatus.ACCEPTED) {
    throw new ForbiddenException(
      'Numbers are shared only while a donor is accepted for the request',
    );
  }
  if (!response.contactConsent || !response.request.contactConsent) {
    throw new ForbiddenException('Both people must agree to share numbers');
  }
}
