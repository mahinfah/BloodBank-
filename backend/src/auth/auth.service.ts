import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../audit-logs/audit.service.js';
import { HospitalStaff, Role, StaffStatus, User } from '../db/index.js';
import type { LoginDto } from './dtos/login.dto.js';
import type { RegisterDto, StaffRegisterDto } from './dtos/register.dto.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  register(dto: RegisterDto, role: Role.DONOR | Role.REQUESTER) {
    return this.createUser(this.dataSource.manager, dto, role);
  }

  async registerStaff(dto: StaffRegisterDto) {
    return this.dataSource.transaction(async (manager) => {
      const invite = await manager.findOne(HospitalStaff, {
        where: { inviteCode: dto.inviteCode },
        lock: { mode: 'pessimistic_write' },
      });
      if (!invite || invite.status !== StaffStatus.INVITED) {
        throw new ConflictException('Invalid or already used invite code');
      }
      const ttlMs = Number(this.config.get('INVITE_TTL_HOURS')) * 3_600_000;
      if (Date.now() - invite.createdAt.getTime() > ttlMs) {
        throw new ConflictException('Invite code has expired');
      }
      const user = await this.createUser(manager, dto, Role.HOSPITAL_STAFF);
      invite.userId = user.id;
      invite.status = StaffStatus.ACTIVE;
      await manager.save(invite);
      await this.audit.log(
        manager,
        { id: user.id },
        'STAFF_JOINED',
        'hospital_staff',
        invite.id,
      );
      return { ...user, hospitalId: invite.hospitalId };
    });
  }

  /** One login for all four roles. The answer tells the web app which role it is. */
  async login(dto: LoginDto) {
    const user = await this.dataSource.manager
      .createQueryBuilder(User, 'u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email: dto.email })
      .getOne();
    if (
      !user ||
      !(await this.passwords.compare(dto.password, user.passwordHash))
    ) {
      throw new UnauthorizedException('Wrong email or password');
    }
    if (!user.isActive) throw new ForbiddenException('Account is suspended');
    if (user.role === Role.HOSPITAL_STAFF) {
      const active = await this.dataSource.manager.existsBy(HospitalStaff, {
        userId: user.id,
        status: StaffStatus.ACTIVE,
      });
      if (!active) throw new ForbiddenException('Staff access is not active');
    }
    return { ...(await this.tokens.sign(user)), role: user.role };
  }

  private async createUser(
    manager: EntityManager,
    dto: RegisterDto,
    role: Role,
  ) {
    const user = await manager.save(
      manager.create(User, {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
        passwordHash: await this.passwords.hash(dto.password),
        role,
      }),
    );
    return { id: user.id, name: user.name, email: user.email, role: user.role };
  }
}
