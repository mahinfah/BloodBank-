import { IsEnum, IsOptional } from 'class-validator';
import { PageDto } from '../common/dtos.js';
import { HoldStatus } from '../db/index.js';

export class QueryHoldDto extends PageDto {
  @IsOptional()
  @IsEnum(HoldStatus)
  status?: HoldStatus;
}
