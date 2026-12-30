import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Role } from '../db/index.js';
import { SetRuleDto } from './dtos/set-rule.dto.js';
import { SettingsService } from './settings.service.js';

@Controller('settings')
@Roles(Role.ADMIN)
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  list() {
    return this.settings.list();
  }

  @Put(':key')
  set(@Param('key') key: string, @Body() dto: SetRuleDto, @Req() req: Request) {
    return this.settings.set(key, dto.value, actorOf(req));
  }
}
