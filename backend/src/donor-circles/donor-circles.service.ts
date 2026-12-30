import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { assertPhoneVerified } from '../auth/phone.service.js';
import { BloodRequestsService } from '../blood-requests/blood-requests.service.js';
import { addDays, dhakaDate, endOfDhakaDay } from '../common/utils/dates.js';
import { firstName } from '../common/utils/phone.js';
import {
  Block,
  BloodRequest,
  CircleMember,
  DonorCircle,
  DonorProfile,
  LIVE_REQUEST,
  MemberStatus,
  Urgency,
  User,
} from '../db/index.js';
import { compatibleGroups } from '../matching/compatibility.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { usesDonorRounds } from '../settings/rules.js';
import { SettingsService } from '../settings/settings.service.js';
import type {
  CreateCircleDto,
  InviteDonorDto,
  UpdateCircleDto,
} from './dtos/circle.dto.js';

const MAX_MEMBERS = 30;

/**
 * Donor circles: regular donors for a patient who needs blood again and again.
 * Each due date creates a normal request, so the hospital still approves it and
 * stock is still used first. Members who are ready are then asked before anyone else.
 */
@Injectable()
export class DonorCirclesService {
  private readonly logger = new Logger(DonorCirclesService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly requests: BloodRequestsService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ----- requester -----

  create(requesterId: number, dto: CreateCircleDto) {
    if (!usesDonorRounds(dto.componentType)) {
      throw new BadRequestException(
        'Donor circles work for whole blood and red cells only',
      );
    }
    this.assertFuture(dto.nextDate);
    return this.dataSource.transaction(async (manager) => {
      await assertPhoneVerified(manager, requesterId);
      await this.requests.assertRequestable(manager, requesterId, dto);
      const { shareContact, ...data } = dto;
      return manager.save(
        manager.create(DonorCircle, {
          ...data,
          requesterId,
          contactConsent: shareContact ?? false,
        }),
      );
    });
  }

  async findMine(requesterId: number) {
    const circles = await this.dataSource.manager.find(DonorCircle, {
      where: { requesterId },
      relations: { patient: true, hospital: true },
      order: { id: 'DESC' },
    });
    const members = circles.length
      ? await this.dataSource.manager.find(CircleMember, {
          where: {
            circleId: In(circles.map((c) => c.id)),
            status: MemberStatus.ACTIVE,
          },
          relations: { donor: true },
        })
      : [];
    return circles.map((c) => ({
      ...c,
      // Only donors who agreed are shown, and only by first name.
      members: members
        .filter((m) => m.circleId === c.id)
        .map((m) => ({ id: m.id, firstName: firstName(m.donor.name) })),
    }));
  }

  update(requesterId: number, id: number, dto: UpdateCircleDto) {
    if (dto.nextDate) this.assertFuture(dto.nextDate);
    return this.dataSource.transaction(async (manager) => {
      const circle = await this.lockOwn(manager, requesterId, id);
      const { shareContact, ...data } = dto;
      manager.merge(DonorCircle, circle, data);
      if (shareContact !== undefined) circle.contactConsent = shareContact;
      await this.requests.assertRequestable(manager, requesterId, circle);
      return manager.save(circle);
    });
  }

  close(requesterId: number, id: number) {
    return this.dataSource.transaction(async (manager) => {
      const circle = await this.lockOwn(manager, requesterId, id);
      circle.isActive = false;
      await manager.save(circle);
    });
  }

  /** The answer is always the same, so this route cannot be used to look up who is a donor. */
  async invite(requesterId: number, id: number, dto: InviteDonorDto) {
    await this.dataSource.transaction(async (manager) => {
      const circle = await this.lockOwn(manager, requesterId, id);
      const count = await manager.countBy(CircleMember, { circleId: id });
      const donor = await manager.findOneBy(User, {
        phone: dto.phone,
        isActive: true,
      });
      if (!donor || count >= MAX_MEMBERS) return;
      const suitable = await manager.existsBy(DonorProfile, {
        userId: donor.id,
        bloodGroup: In(
          compatibleGroups(circle.bloodGroup, circle.componentType),
        ),
      });
      const blocked = await manager.existsBy(Block, [
        { blockerId: donor.id, blockedId: requesterId },
        { blockerId: requesterId, blockedId: donor.id },
      ]);
      const known = await manager.existsBy(CircleMember, {
        circleId: id,
        donorId: donor.id,
      });
      // Someone who declined or left is not invited again.
      if (!suitable || blocked || known) return;
      const member = await manager.save(
        manager.create(CircleMember, { circleId: id, donorId: donor.id }),
      );
      await this.notifications.notify(manager, [donor.id], {
        key: `circle-invite:${member.id}`,
        title: 'You are invited to a donor circle',
        body: `A patient needs ${circle.bloodGroup} blood every ${circle.intervalDays} days. Open the app to join or decline.`,
      });
    });
    return {
      message:
        'If this number belongs to a donor with a suitable blood group, they will get an invitation',
    };
  }

  // ----- donor -----

  /** Shows the need, never the patient's name. */
  async forDonor(donorId: number) {
    const rows = await this.dataSource.manager.find(CircleMember, {
      where: {
        donorId,
        status: In([MemberStatus.INVITED, MemberStatus.ACTIVE]),
        circle: { isActive: true },
      },
      relations: { circle: { hospital: true, requester: true } },
      order: { id: 'DESC' },
    });
    return rows.map((m) => ({
      circleId: m.circleId,
      myStatus: m.status,
      startedBy: firstName(m.circle.requester.name),
      bloodGroup: m.circle.bloodGroup,
      componentType: m.circle.componentType,
      unitsNeeded: m.circle.unitsNeeded,
      intervalDays: m.circle.intervalDays,
      nextDate: m.circle.nextDate,
      hospital: { name: m.circle.hospital.name, city: m.circle.hospital.city },
    }));
  }

  /** A donor joins only by accepting, and can leave at any time. */
  answer(donorId: number, circleId: number, accept: boolean) {
    return this.dataSource.transaction(async (manager) => {
      const member = await manager.findOne(CircleMember, {
        where: { circleId, donorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!member) throw new NotFoundException('Invitation not found');
      if (member.status === MemberStatus.INVITED) {
        member.status = accept ? MemberStatus.ACTIVE : MemberStatus.DECLINED;
      } else if (member.status === MemberStatus.ACTIVE && !accept) {
        member.status = MemberStatus.LEFT;
      } else {
        throw new ConflictException(`You already answered: ${member.status}`);
      }
      member.respondedAt = new Date();
      await manager.save(member);
      return { circleId, status: member.status };
    });
  }

  // ----- timer -----

  /** Creates the request for one due circle and moves its date forward. */
  async runDue(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const circle = await manager.findOne(DonorCircle, {
        where: { id },
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
      });
      const { circle_lead_days } = await this.settings.rules(manager);
      const today = dhakaDate();
      if (
        !circle?.isActive ||
        circle.nextDate > addDays(today, circle_lead_days)
      ) {
        return;
      }
      const due = circle.nextDate;
      do {
        circle.nextDate = addDays(circle.nextDate, circle.intervalDays);
      } while (circle.nextDate <= today);
      await manager.save(circle);

      // A date missed while the app was off is not turned into a request that is already late.
      if (due < today) return;
      const requester = await manager.findOneByOrFail(User, {
        id: circle.requesterId,
      });
      if (!requester.isActive) return;

      const problem = await this.problemWith(manager, circle);
      if (problem) {
        this.logger.warn(`Circle ${id} skipped ${due}: ${problem}`);
        await this.notifications.notify(manager, [circle.requesterId], {
          key: `circle-skipped:${id}:${due}`,
          title: 'Your donor circle needs you',
          body: `We could not create the request for ${due}: ${problem}. Please send a request yourself.`,
        });
        return;
      }
      const request = await this.requests.open(manager, {
        requesterId: circle.requesterId,
        patientId: circle.patientId,
        hospitalId: circle.hospitalId,
        bloodGroup: circle.bloodGroup,
        componentType: circle.componentType,
        unitsNeeded: circle.unitsNeeded,
        urgency: Urgency.NORMAL,
        neededBy: endOfDhakaDay(due),
        contactConsent: circle.contactConsent,
        circleId: circle.id,
      });
      await this.notifications.notify(manager, [circle.requesterId], {
        key: `circle-request:${request.id}`,
        title: 'Your donor circle created a request',
        body: `Request ${request.id} for ${due} is waiting for the hospital's approval.`,
      });
    });
  }

  private async problemWith(manager: EntityManager, circle: DonorCircle) {
    try {
      await this.requests.assertRequestable(
        manager,
        circle.requesterId,
        circle,
      );
    } catch (e) {
      return (e as Error).message;
    }
    const open = await manager.existsBy(BloodRequest, {
      patientId: circle.patientId,
      hospitalId: circle.hospitalId,
      bloodGroup: circle.bloodGroup,
      componentType: circle.componentType,
      status: In(LIVE_REQUEST),
    });
    return open ? 'the patient already has an open request' : null;
  }

  private assertFuture(date: string) {
    if (date <= dhakaDate()) {
      throw new BadRequestException('nextDate must be after today');
    }
  }

  private async lockOwn(
    manager: EntityManager,
    requesterId: number,
    id: number,
  ) {
    const circle = await manager.findOne(DonorCircle, {
      where: { id, requesterId, isActive: true },
      lock: { mode: 'pessimistic_write' },
    });
    if (!circle) throw new NotFoundException('Donor circle not found');
    return circle;
  }
}
