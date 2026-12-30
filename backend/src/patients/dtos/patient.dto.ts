import { PartialType } from '@nestjs/mapped-types';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PageDto } from '../../common/dtos.js';

export class CreatePatientDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(130)
  age?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  gender?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  ward?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  bed?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class UpdatePatientDto extends PartialType(CreatePatientDto) {}

export class QueryPatientDto extends PageDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
