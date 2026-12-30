import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, ILike, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { pageOf, type MapPointDto } from '../common/dtos.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';
import { Hospital, HospitalStaff, Role, StaffStatus } from '../db/index.js';
import type {
  CreateHospitalDto,
  InviteStaffDto,
  QueryHospitalDto,
  UpdateHospitalDto,
} from './dtos/hospital.dto.js';

const toPoint = (p: MapPointDto) => ({
  type: 'Point' as const,
  coordinates: [p.longitude, p.latitude],
});

@Injectable()
export class HospitalsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  create(dto: CreateHospitalDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const { location, ...data } = dto;
      const hospital = await manager.save(
        manager.create(Hospital, {
          ...data,
          location: location ? toPoint(location) : null,
        }),
      );
      await this.audit.log(
        manager,
        actor,
        'HOSPITAL_ADDED',
        'hospitals',
        hospital.id,
      );
      return hospital;
    });
  }

  /** Everyone except admins sees verified hospitals only. */
  async findAll(q: QueryHospitalDto, actor: AuthActor) {
    const found = await this.dataSource.getRepository(Hospital).findAndCount({
      where: {
        ...(actor.role !== Role.ADMIN && { isVerified: true }),
        ...(q.city && { city: ILike(`%${q.city}%`) }),
      },
      order: { name: 'ASC' },
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    });
    return pageOf(found, q);
  }

  update(id: number, dto: UpdateHospitalDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const hospital = await this.lock(manager, id);
      const { location, ...data } = dto;
      manager.merge(Hospital, hospital, data);
      if (location) hospital.location = toPoint(location);
      await manager.save(hospital);
      await this.audit.log(
        manager,
        actor,
        'HOSPITAL_CHANGED',
        'hospitals',
        id,
        {
          new: { ...dto },
        },
      );
      return hospital;
    });
  }

  verify(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const hospital = await this.lock(manager, id);
      if (!hospital.location) {
        throw new ConflictException('Add the map point of the hospital first');
      }
      hospital.isVerified = true;
      await manager.save(hospital);
      await this.audit.log(
        manager,
        actor,
        'HOSPITAL_VERIFIED',
        'hospitals',
        id,
      );
      return hospital;
    });
  }

  /** The code is shown once, works once, and expires. */
  inviteStaff(hospitalId: number, dto: InviteStaffDto, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      await this.lock(manager, hospitalId);
      const invite = await manager.save(
        manager.create(HospitalStaff, {
          hospitalId,
          designation: dto.designation ?? null,
          inviteCode: randomBytes(24).toString('base64url'),
        }),
      );
      await this.audit.log(
        manager,
        actor,
        'STAFF_INVITED',
        'hospital_staff',
        invite.id,
      );
      return { id: invite.id, hospitalId, inviteCode: invite.inviteCode };
    });
  }

  async staff(hospitalId: number) {
    const rows = await this.dataSource.manager.find(HospitalStaff, {
      where: { hospitalId },
      relations: { user: true },
      order: { id: 'ASC' },
    });
    return rows.map((s) => ({
      id: s.id,
      name: s.user?.name ?? null,
      email: s.user?.email ?? null,
      designation: s.designation,
      status: s.status,
    }));
  }

  /** Access ends on the person's next click, because every call checks this status. */
  revokeStaff(id: number, actor: AuthActor) {
    return this.dataSource.transaction(async (manager) => {
      const staff = await manager.findOne(HospitalStaff, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!staff) throw new NotFoundException('Staff member not found');
      staff.status = StaffStatus.REVOKED;
      await manager.save(staff);
      await this.audit.log(
        manager,
        actor,
        'STAFF_REVOKED',
        'hospital_staff',
        id,
      );
      return { id, status: staff.status };
    });
  }

  private async lock(manager: EntityManager, id: number) {
    const hospital = await manager.findOne(Hospital, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!hospital) throw new NotFoundException('Hospital not found');
    return hospital;
  }
}
