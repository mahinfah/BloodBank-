import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { pageOf, type MapPointDto, type PageDto } from '../common/dtos.js';
import { dhakaDate } from '../common/utils/dates.js';
import {
  Donation,
  DonorProfile,
  RequestResponse,
  ResponseStatus,
} from '../db/index.js';
import type { CreateDonorProfileDto } from './dtos/create-donor-profile.dto.js';
import type { UpdateDonorProfileDto } from './dtos/update-donor-profile.dto.js';
import { EligibilityService } from './eligibility.service.js';

/** Two decimals are about 1 km, so the stored point never shows the exact home. */
const roundPoint = (degrees: number) => Math.round(degrees * 100) / 100;

@Injectable()
export class DonorsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eligibility: EligibilityService,
  ) {}

  private get profiles() {
    return this.dataSource.getRepository(DonorProfile);
  }

  async createMine(userId: number, dto: CreateDonorProfileDto) {
    this.assertPast(dto);
    if (await this.profiles.existsBy({ userId })) {
      throw new ConflictException('You already have a donor profile');
    }
    const saved = await this.profiles.save(
      this.profiles.create({ ...dto, userId }),
    );
    return this.getMine(saved.userId);
  }

  async getMine(userId: number): Promise<DonorProfile> {
    const profile = await this.profiles.findOneBy({ userId });
    if (!profile)
      throw new NotFoundException('Create your donor profile first');
    return profile;
  }

  async updateMine(userId: number, dto: UpdateDonorProfileDto) {
    this.assertPast(dto);
    const profile = await this.getMine(userId);
    if (Object.keys(dto).length) {
      await this.profiles.update(profile.id, { ...dto });
    }
    return this.getMine(userId);
  }

  async setLocation(userId: number, dto: MapPointDto) {
    const profile = await this.getMine(userId);
    await this.profiles.update(profile.id, {
      location: {
        type: 'Point',
        coordinates: [roundPoint(dto.longitude), roundPoint(dto.latitude)],
      },
    });
    return this.getMine(userId);
  }

  async removeMine(userId: number) {
    const profile = await this.getMine(userId);
    const promised = await this.dataSource.manager.existsBy(RequestResponse, {
      donorId: userId,
      status: In([ResponseStatus.ACCEPTED, ResponseStatus.STANDBY]),
    });
    if (promised) {
      throw new ConflictException('Withdraw from your current request first');
    }
    await this.profiles.remove(profile);
  }

  /** The ready-again date (feature: donors know exactly when they can help again). */
  async myEligibility(userId: number) {
    const profile = await this.getMine(userId);
    const result = await this.eligibility.check(profile);
    return {
      ...result,
      receivingRequests:
        result.eligible &&
        profile.isAvailable &&
        profile.alertsEnabled &&
        !!profile.location,
      note: 'The hospital checks your health again before every donation.',
    };
  }

  async myDonations(userId: number, q: PageDto) {
    const [rows, total] = await this.dataSource
      .getRepository(Donation)
      .findAndCount({
        where: { donorId: userId },
        relations: { hospital: true },
        order: { donatedAt: 'DESC' },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      });
    return pageOf(
      [
        rows.map((d) => ({
          id: d.id,
          donatedAt: d.donatedAt,
          units: d.units,
          hospital: d.hospital.name,
        })),
        total,
      ],
      q,
    );
  }

  private assertPast(dto: UpdateDonorProfileDto & { dateOfBirth?: string }) {
    const today = dhakaDate();
    for (const date of [dto.dateOfBirth, dto.selfReportedDonationDate]) {
      if (date && date > today) {
        throw new BadRequestException('A date cannot be in the future');
      }
    }
  }
}
