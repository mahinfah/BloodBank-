import { IsDefined } from 'class-validator';

export class SetRuleDto {
  /** A number, or a list of numbers for round_radii_km. */
  @IsDefined()
  value: number | number[];
}
