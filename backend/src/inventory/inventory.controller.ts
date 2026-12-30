import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Role } from '../db/index.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Roles } from '../auth/roles.decorator.js';
import { InventoryService } from './inventory.service.js';
import { CreateInventoryDto } from './dtos/create-inventory.dto.js';
import { AdjustInventoryDto } from './dtos/adjust-inventory.dto.js';
import { QueryInventoryDto } from './dtos/query-inventory.dto.js';

@Controller('blood-inventory')
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Get()
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  findAll(@Query() q: QueryInventoryDto) {
    return this.inventoryService.findAll(q);
  }

  @Get('low-stock')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  lowStock(
    @Req() req: Request,
    @Query('hospitalId', new ParseIntPipe({ optional: true }))
    hospitalId?: number,
  ) {
    return this.inventoryService.lowStock(actorOf(req), hospitalId);
  }

  @Get(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.inventoryService.findOne(id);
  }

  @Post()
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  create(@Body() dto: CreateInventoryDto, @Req() req: Request) {
    return this.inventoryService.create(dto, actorOf(req));
  }

  @Patch(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  adjust(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AdjustInventoryDto,
    @Req() req: Request,
  ) {
    return this.inventoryService.adjust(id, dto, actorOf(req));
  }

  @Delete(':id')
  @Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    await this.inventoryService.remove(id, actorOf(req));
    return { message: 'Inventory row deleted' };
  }
}
