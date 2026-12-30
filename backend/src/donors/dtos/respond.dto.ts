import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class RespondDto {
  @IsBoolean()
  accept: boolean;

  /** The donor's own agreement to share their number with the requester. */
  @IsOptional()
  @IsBoolean()
  shareContact?: boolean;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  eta?: Date;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
