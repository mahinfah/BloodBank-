import { Matches } from 'class-validator';

export class ConfirmPhoneDto {
  @Matches(/^\d{6}$/, { message: 'code must be 6 digits' })
  code: string;
}
