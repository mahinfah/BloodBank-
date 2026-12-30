import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { BloodGroup, Gender } from '../../db/index.js';
import { IsCalendarDate } from '../../common/validators.js';

export class CreateDonorProfileDto {
  @IsEnum(BloodGroup, {
    message: 'bloodGroup must be one of A+, A-, B+, B-, AB+, AB-, O+, O-',
  })
  bloodGroup: BloodGroup;

  @IsCalendarDate()
  dateOfBirth: string;

  @IsNumber()
  @Min(30)
  @Max(200)
  weightKg: number;

  /** Decides the waiting period. Without it the longer period is used. */
  @IsOptional()
  @IsEnum(Gender)
  gender?: Gender;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  area?: string;

  /** Blood given somewhere else, so the ready-again date is right from the first day. */
  @ValidateIf((o: CreateDonorProfileDto) => o.selfReportedDonationDate != null)
  @IsCalendarDate()
  selfReportedDonationDate?: string | null;

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  /** Pauses requests without leaving the site. */
  @IsOptional()
  @IsBoolean()
  alertsEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  readyReminderEnabled?: boolean;
}
