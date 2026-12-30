import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PageDto } from '../common/dtos.js';
import { Role } from '../db/index.js';

export class QueryUserDto extends PageDto {
  @IsOptional()
  @IsEnum(Role)
  role?: Role;

  @IsOptional()
  @IsIn(['true', 'false'])
  active?: 'true' | 'false';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class SetActiveDto {
  @IsBoolean()
  active: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
