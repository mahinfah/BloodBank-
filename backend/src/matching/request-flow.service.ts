import { Injectable, NotFoundException } from '@nestjs/common';
import { In, type EntityManager } from 'typeorm';
import { AuditService, type AuditActor } from '../audit-logs/audit.service.js';
import { minutesFrom } from '../common/utils/dates.js';
import {
  BloodRequest,
  CircleMember,
  Donation,
  HoldStatus,
  Hospital,
  LIVE_REQUEST,
  RequestResponse,
  RequestStatus,
  ResponseStatus,
  StockHold,
} from '../db/index.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { roundWait, usesDonorRounds } from '../settings/rules.js';
import { SettingsService } from '../settings/settings.service.js';
import { DonorSearchService } from './donor-search.service.js';
import { StockSearchService } from './stock-search.service.js';

const { ASKED, ACCEPTED, STANDBY, CLOSED } = ResponseStatus;

export type FinalStage =
  RequestStatus.FULFILLED | RequestStatus.CANCELLED | RequestStatus.EXPIRED;

export interface Coverage {
  /** Units already given: handed over from stock or donated for this request. */
  covered: number;
  /** Units reserved in stock. */
  held: number;
  /** Units that only donors can cover. */
  neededFromDonors: number;
}

/**
 * The only code that moves a request between stages.
 *
 * Every method needs the request row locked first (see `lock`). Locks are always
 * taken in the same order: request, donor profile, stock. That order prevents deadlocks.
 */
@Injectable()
export class RequestFlowService {
  constructor(
    private readonly stockSearch: StockSearchService,
    private readonly donorSearch: DonorSearchService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async lock(manager: EntityManager, id: number): Promise<BloodRequest> {
    const request = await manager.findOne(BloodRequest, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!request) throw new NotFoundException('Request not found');
    return request;
  }

  async coverage(
    manager: EntityManager,
    request: BloodRequest,
  ): Promise<Coverage> {
    const sumHolds = (status: HoldStatus) =>
      manager.sum(StockHold, 'units', { requestId: request.id, status });
    const handedOver = (await sumHolds(HoldStatus.HANDED_OVER)) ?? 0;
    const held = (await sumHolds(HoldStatus.ACTIVE)) ?? 0;
    const donated =
      (await manager.sum(Donation, 'unitsForRequest', {
        requestId: request.id,
      })) ?? 0;
    const covered = handedOver + donated;
    return {
      covered,
      held,
      neededFromDonors: Math.max(0, request.unitsNeeded - covered - held),
    };
  }

  /** Runs after approval and after a hold ends: stock first, then donors. */
  async search(manager: EntityManager, request: BloodRequest) {
    const rules = await this.settings.rules(manager);
    const { neededFromDonors } = await this.coverage(manager, request);
    if (neededFromDonors > 0) {
      await this.stockSearch.holdUnits(
        manager,
        request,
        neededFromDonors,
        rules,
      );
    }
    await this.settle(manager, request);
  }

  /**
   * Works out the right stage from what is covered, held and promised.
   * Called after every change, so the stage can never disagree with the facts.
   */
  async settle(manager: EntityManager, request: BloodRequest) {
    const { covered, held, neededFromDonors } = await this.coverage(
      manager,
      request,
    );
    if (covered >= request.unitsNeeded) {
      return this.finish(manager, request, RequestStatus.FULFILLED);
    }
    const rules = await this.settings.rules(manager);

    if (!usesDonorRounds(request.componentType)) {
      // Platelets and plasma: keep looking in stock while staff arrange donors themselves.
      const waiting = neededFromDonors > 0;
      if (waiting) {
        await this.notifications.notifyStaff(manager, request.hospitalId, {
          key: `arrange:${request.id}`,
          title: `Request ${request.id} needs you to arrange donors`,
          body: `Stock does not cover this ${request.componentType} request. ${neededFromDonors} units are still needed.`,
        });
      }
      return this.move(
        manager,
        request,
        waiting ? RequestStatus.OPEN : RequestStatus.STOCK_HELD,
        waiting
          ? minutesFrom(new Date(), roundWait(rules, request.urgency))
          : null,
      );
    }

    await this.balanceDonors(
      manager,
      request,
      neededFromDonors,
      rules.standby_donors,
    );
    if (neededFromDonors === 0 && held > 0) {
      return this.move(manager, request, RequestStatus.STOCK_HELD, null);
    }

    const accepted = await this.count(manager, request, ACCEPTED);
    if (accepted >= neededFromDonors) {
      return this.move(manager, request, RequestStatus.MATCHED, null);
    }
    const wasSearching = request.status === RequestStatus.SEARCHING;
    await this.move(
      manager,
      request,
      RequestStatus.SEARCHING,
      request.nextRoundAt,
    );
    // Ask at once when the search starts, or when everyone asked has answered.
    const waitingForAnswers = await this.count(manager, request, ASKED);
    if (!wasSearching || waitingForAnswers === 0) {
      await this.runRound(manager, request);
    }
  }

  /** One donor round: ask a few donors, save when the next round is due. */
  async runRound(manager: EntityManager, request: BloodRequest) {
    const rules = await this.settings.rules(manager);
    const asked = await manager.countBy(RequestResponse, {
      requestId: request.id,
    });
    const limit = Math.min(
      rules.donors_per_round,
      rules.max_donors_asked - asked,
    );
    if (limit <= 0) {
      request.nextRoundAt = null;
      await manager.save(request);
      return this.tellSearchIsHard(manager, request);
    }

    // Widen the circle each round, and skip distances where nobody can help.
    const last = rules.round_radii_km.at(-1)!;
    let radius = this.nextRadius(rules.round_radii_km, request.searchRadiusKm);
    let found = await this.donorSearch.find(
      manager,
      request,
      radius,
      limit,
      rules,
    );
    while (!found.length && radius < last) {
      radius = this.nextRadius(rules.round_radii_km, radius);
      found = await this.donorSearch.find(
        manager,
        request,
        radius,
        limit,
        rules,
      );
    }

    request.searchRadiusKm = radius;
    request.nextRoundAt = minutesFrom(
      new Date(),
      roundWait(rules, request.urgency),
    );
    if (!found.length) {
      // Keep trying on the same timer, because a new donor may become ready.
      await manager.save(request);
      return this.tellSearchIsHard(manager, request);
    }
    request.currentRound += 1;
    await manager.save(request);

    const hospital = await manager.findOneByOrFail(Hospital, {
      id: request.hospitalId,
    });
    for (const c of found) {
      const response = await manager.save(
        manager.create(RequestResponse, {
          requestId: request.id,
          donorId: c.donorId,
          status: ASKED,
          round: request.currentRound,
          distanceKm: c.distanceKm,
        }),
      );
      if (c.inCircle) {
        await manager.increment(
          CircleMember,
          { circleId: request.circleId!, donorId: c.donorId },
          'turn',
          1,
        );
      }
      const near =
        c.distanceKm === null
          ? ''
          : `, about ${Math.max(1, Math.round(c.distanceKm))} km away`;
      await this.notifications.notify(manager, [c.donorId], {
        key: `ask:${response.id}`,
        title: `${request.bloodGroup} blood is needed (${request.urgency.toLowerCase()})`,
        body: `${hospital.name}, ${hospital.city}${near}. Open the app to accept or decline.`,
      });
    }
  }

  /** Ends a request: frees stock, thanks or releases every donor, stops the timer. */
  async finish(
    manager: EntityManager,
    request: BloodRequest,
    stage: FinalStage,
    actor: AuditActor = { id: null },
  ) {
    await this.stockSearch.freeHolds(manager, request.id, HoldStatus.RELEASED);
    await this.closeDonors(manager, request, [ASKED, ACCEPTED, STANDBY]);
    request.finishedAt = new Date();
    await this.move(manager, request, stage, null, actor);
    const text = {
      [RequestStatus.FULFILLED]: 'All the blood you asked for is covered.',
      [RequestStatus.CANCELLED]: 'The request was cancelled.',
      [RequestStatus.EXPIRED]:
        'The time limit passed before it was covered. You can send a new request.',
    }[stage];
    await this.notifications.notify(manager, [request.requesterId], {
      key: `finished:${request.id}`,
      title: `Request ${request.id}: ${stage.toLowerCase()}`,
      body: text,
    });
  }

  /**
   * A donor leaves a request: withdrew, was blocked, or was suspended.
   * Settling then moves the standby donor into the free place in the same transaction.
   */
  async dropDonor(
    manager: EntityManager,
    request: BloodRequest,
    response: RequestResponse,
    status: ResponseStatus.WITHDRAWN | ResponseStatus.CLOSED,
  ) {
    response.status = status;
    response.respondedAt ??= new Date();
    await manager.save(response);
    await this.settle(manager, request);
  }

  /** Changes the stage and logs it. */
  async move(
    manager: EntityManager,
    request: BloodRequest,
    stage: RequestStatus,
    nextRoundAt: Date | null,
    actor: AuditActor = { id: null },
  ) {
    const old = request.status;
    request.status = stage;
    request.nextRoundAt = nextRoundAt;
    await manager.save(request);
    if (old !== stage) {
      await this.audit.log(
        manager,
        actor,
        'REQUEST_STAGE',
        'blood_requests',
        request.id,
        { old: { status: old }, new: { status: stage } },
      );
    }
  }

  isLive(request: BloodRequest) {
    return LIVE_REQUEST.includes(request.status);
  }

  private count(
    manager: EntityManager,
    request: BloodRequest,
    status: ResponseStatus,
  ) {
    return manager.countBy(RequestResponse, { requestId: request.id, status });
  }

  /**
   * Keeps exactly the needed number of accepted donors, plus the standby.
   * This is where a standby donor takes over from someone who withdrew.
   */
  private async balanceDonors(
    manager: EntityManager,
    request: BloodRequest,
    needed: number,
    standbyPlaces: number,
  ) {
    if (needed === 0) {
      return this.closeDonors(manager, request, [ASKED, ACCEPTED, STANDBY]);
    }
    const promised = await manager.find(RequestResponse, {
      where: { requestId: request.id, status: In([ACCEPTED, STANDBY]) },
      order: { respondedAt: 'ASC', id: 'ASC' },
    });
    const accepted = promised.filter((r) => r.status === ACCEPTED);
    const standby = promised.filter((r) => r.status === STANDBY);

    while (accepted.length < needed && standby.length) {
      const next = standby.shift()!;
      next.status = ACCEPTED;
      await manager.save(next);
      accepted.push(next);
      await this.notifications.notify(manager, [next.donorId], {
        key: `promoted:${next.id}:${Date.now()}`,
        title: 'You are needed now',
        body: `Another donor could not come, so you are now the donor for request ${request.id}. Please open the app for the hospital details.`,
      });
    }
    while (accepted.length > needed) {
      const extra = accepted.pop()!;
      extra.status = STANDBY;
      await manager.save(extra);
      standby.unshift(extra);
      await this.notifications.notify(manager, [extra.donorId], {
        key: `to-standby:${extra.id}:${Date.now()}`,
        title: 'You are on standby',
        body: `Request ${request.id} is covered for now. Please wait at home; we will tell you if you are needed.`,
      });
    }

    if (accepted.length >= needed && standby.length >= standbyPlaces) {
      await this.closeDonors(manager, request, [ASKED]);
    }
  }

  private async closeDonors(
    manager: EntityManager,
    request: BloodRequest,
    statuses: ResponseStatus[],
  ) {
    const open = await manager.find(RequestResponse, {
      where: { requestId: request.id, status: In(statuses) },
    });
    if (!open.length) return;
    await manager.update(
      RequestResponse,
      { id: In(open.map((r) => r.id)) },
      { status: CLOSED },
    );
    await this.notifications.notify(
      manager,
      open.map((r) => r.donorId),
      {
        key: `closed:${request.id}`,
        title: 'You are no longer needed, thank you',
        body: `Request ${request.id} does not need another donor. Thank you for being ready to help.`,
      },
    );
  }

  private nextRadius(radii: number[], current: number | null) {
    return radii.find((r) => r > (current ?? 0)) ?? radii.at(-1)!;
  }

  private async tellSearchIsHard(
    manager: EntityManager,
    request: BloodRequest,
  ) {
    const alert = {
      key: `hard-search:${request.id}`,
      title: `Request ${request.id} still needs donors`,
      body: 'We have asked every suitable donor we can. Please also look for donors yourself.',
    };
    await this.notifications.notify(manager, [request.requesterId], alert);
    await this.notifications.notifyStaff(manager, request.hospitalId, alert);
  }
}
