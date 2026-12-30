import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { AuthService } from './auth.service.js';
import { ConfirmPhoneDto } from './dtos/confirm-phone.dto.js';
import { LoginDto } from './dtos/login.dto.js';
import { RegisterDto, StaffRegisterDto } from './dtos/register.dto.js';
import { PhoneService } from './phone.service.js';
import { Public } from './public.decorator.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly phone: PhoneService,
  ) {}

  @Public()
  @Post('donor/register')
  registerDonor(@Body() dto: RegisterDto) {
    return this.auth.register(dto, Role.DONOR);
  }

  @Public()
  @Post('requester/register')
  registerRequester(@Body() dto: RegisterDto) {
    return this.auth.register(dto, Role.REQUESTER);
  }

  @Public()
  @Post('staff/register')
  registerStaff(@Body() dto: StaffRegisterDto) {
    return this.auth.registerStaff(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Post('phone/start')
  @HttpCode(200)
  startPhone(@Req() req: Request) {
    return this.phone.start(actorOf(req).id);
  }

  @Post('phone/confirm')
  @HttpCode(200)
  confirmPhone(@Body() dto: ConfirmPhoneDto, @Req() req: Request) {
    return this.phone.confirm(actorOf(req).id, dto.code);
  }

  @Get('phone/status')
  phoneStatus(@Req() req: Request) {
    return this.phone.status(actorOf(req).id);
  }
}
