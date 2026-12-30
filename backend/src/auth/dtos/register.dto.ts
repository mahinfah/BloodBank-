import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { normalisePhone } from '../../common/utils/phone.js';

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : v);

/** Shared by donor, requester and staff sign-up. The role never comes from the form. */
export class RegisterDto {
  @Transform(({ value }) => clean(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(255)
  email: string;

  @Transform(({ value }) => normalisePhone(value))
  @Matches(/^\+8801[3-9]\d{8}$/, {
    message: 'phone must be a Bangladeshi mobile number',
  })
  phone: string;

  // bcrypt reads only the first 72 bytes.
  @IsString()
  @MinLength(8, { message: 'password must be at least 8 characters' })
  @MaxLength(72)
  password: string;
}

export class StaffRegisterDto extends RegisterDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  inviteCode: string;
}
