import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { normalisePhone } from '../../common/utils/phone.js';
import { IsCalendarDate } from '../../common/validators.js';
import { BloodGroup, ComponentType } from '../../db/index.js';

export class CreateCircleDto {
  @IsInt()
  patientId: number;

  @IsInt()
  hospitalId: number;

  @IsEnum(BloodGroup)
  bloodGroup: BloodGroup;

  @IsEnum(ComponentType)
  componentType: ComponentType;

  @IsInt()
  @Min(1)
  unitsNeeded: number;

  @IsInt()
  @Min(7)
  @Max(365)
  intervalDays: number;

  /** The next day the patient needs blood. */
  @IsCalendarDate()
  nextDate: string;

  @IsOptional()
  @IsBoolean()
  shareContact?: boolean;
}

export class UpdateCircleDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  unitsNeeded?: number;

  @IsOptional()
  @IsInt()
  @Min(7)
  @Max(365)
  intervalDays?: number;

  @IsOptional()
  @IsCalendarDate()
  nextDate?: string;

  @IsOptional()
  @IsBoolean()
  shareContact?: boolean;
}

export class InviteDonorDto {
  @Transform(({ value }) => normalisePhone(value))
  @Matches(/^\+8801[3-9]\d{8}$/, {
    message: 'phone must be a Bangladeshi mobile number',
  })
  phone: string;
}

export class CircleAnswerDto {
  /** true joins. false declines the invitation, or leaves the circle later. */
  @IsBoolean()
  accept: boolean;
}
