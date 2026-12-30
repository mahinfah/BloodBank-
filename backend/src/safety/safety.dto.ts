import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PageDto } from '../common/dtos.js';
import { ReportReason, ReportStatus } from '../db/index.js';

/**
 * Names the other person through the request they share, so nobody needs to know
 * a user id and nobody can report or block a stranger.
 */
export class OtherPersonDto {
  @IsInt()
  requestId: number;

  /** Which donor. Needed when a requester reports or blocks. */
  @IsOptional()
  @IsInt()
  responseId?: number;
}

export class CreateReportDto extends OtherPersonDto {
  @IsEnum(ReportReason)
  reason: ReportReason;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class QueryReportDto extends PageDto {
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;
}

export class ResolveReportDto {
  @IsIn([ReportStatus.ACTION_TAKEN, ReportStatus.DISMISSED])
  status: ReportStatus.ACTION_TAKEN | ReportStatus.DISMISSED;

  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  resolutionNote: string;

  /** Also suspends the reported account. */
  @IsOptional()
  @IsBoolean()
  suspend?: boolean;
}
