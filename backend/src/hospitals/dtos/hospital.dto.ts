import { PartialType } from '@nestjs/mapped-types';
import { Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MapPointDto, PageDto } from '../../common/dtos.js';

export class CreateHospitalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  phone: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  licenseNo: string;

  /** Needed before the hospital can be verified, because donors are found by distance. */
  @IsOptional()
  @ValidateNested()
  @Type(() => MapPointDto)
  location?: MapPointDto;
}

export class UpdateHospitalDto extends PartialType(CreateHospitalDto) {}

export class QueryHospitalDto extends PageDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  city?: string;
}

export class InviteStaffDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  designation?: string;
}
