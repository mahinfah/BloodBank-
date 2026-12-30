import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Role } from '../db/index.js';
import { actorOf } from '../common/utils/hospital-scope.js';
import { Roles } from '../auth/roles.decorator.js';
import { InventoryTransactionsService } from './inventory-transactions.service.js';
import { QueryLedgerDto } from './dtos/query-ledger.dto.js';

@Controller('inventory-transactions')
@Roles(Role.HOSPITAL_STAFF, Role.ADMIN)
export class InventoryTransactionsController {
  constructor(private readonly ledgerService: InventoryTransactionsService) {}

  @Get()
  findAll(@Query() q: QueryLedgerDto, @Req() req: Request) {
    return this.ledgerService.findAll(actorOf(req), q);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: Request) {
    return this.ledgerService.findOne(id, actorOf(req));
  }
}
