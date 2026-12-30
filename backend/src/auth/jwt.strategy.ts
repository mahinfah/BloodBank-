import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { DataSource } from 'typeorm';
import { HospitalStaff, Role, StaffStatus, User } from '../db/index.js';
import type { AuthActor } from '../common/utils/hospital-scope.js';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
      ignoreExpiration: false,
    });
  }

  /** Reads the account on every call, so a suspended person loses access at once. */
  async validate(payload: { sub: number }): Promise<AuthActor> {
    const user = await this.dataSource.manager.findOne(User, {
      where: { id: payload.sub },
    });
    if (!user) throw new UnauthorizedException();
    if (!user.isActive) throw new ForbiddenException('Account is suspended');

    let hospitalId: number | undefined;
    if (user.role === Role.HOSPITAL_STAFF) {
      const staff = await this.dataSource.manager.findOne(HospitalStaff, {
        where: { userId: user.id },
      });
      if (!staff || staff.status !== StaffStatus.ACTIVE) {
        throw new ForbiddenException('Staff access is not active');
      }
      hospitalId = staff.hospitalId;
    }
    return { id: user.id, role: user.role, hospitalId };
  }
}
