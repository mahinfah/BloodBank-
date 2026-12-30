import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { PageDto } from '../../common/dtos.js';
import {
  BloodGroup,
  ComponentType,
  RequestStatus,
  Urgency,
} from '../../db/index.js';

/** There is no stage field on purpose: only the server sets the stage. */
export class CreateBloodRequestDto {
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

  @IsOptional()
  @IsEnum(Urgency)
  urgency?: Urgency;

  @Type(() => Date)
  @IsDate()
  neededBy: Date;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  /** The requester's own agreement to share their number with accepted donors. */
  @IsOptional()
  @IsBoolean()
  shareContact?: boolean;
}

export class UpdateBloodRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @IsOptional()
  @IsBoolean()
  shareContact?: boolean;
}

export class QueryBloodRequestDto extends PageDto {
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus;

  @IsOptional()
  @IsEnum(BloodGroup)
  bloodGroup?: BloodGroup;

  @IsOptional()
  @IsEnum(Urgency)
  urgency?: Urgency;
}

export class VerifyRequestDto {
  /** Needed when an admin approves in place of the hospital. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason?: string;
}

export class RejectRequestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
