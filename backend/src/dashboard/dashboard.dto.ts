import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { ComponentType } from '../db/index.js';

export class ChartPeriodDto {
  /** How many calendar months to show, this month included. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(24)
  months = 12;
}

export class StockChartDto extends ChartPeriodDto {
  /** Red cells and plasma cannot replace each other, so stock charts show one kind at a time. */
  @IsOptional()
  @IsEnum(ComponentType)
  componentType = ComponentType.RED_CELLS;
}
