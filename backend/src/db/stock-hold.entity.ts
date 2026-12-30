import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { BloodInventory } from './blood-inventory.entity.js';
import { BloodRequest } from './blood-request.entity.js';
import { HoldStatus } from './enums/index.js';

/** Units promised to one request until expires_at. */
@Entity('stock_holds')
@Index('uq_stock_hold_active', ['requestId', 'inventoryId'], {
  unique: true,
  where: `"status" = 'ACTIVE'`,
})
@Index('idx_stock_holds_expiry', ['expiresAt'], {
  where: `"status" = 'ACTIVE'`,
})
@Check('chk_hold_units', '"units" > 0')
export class StockHold {
  @PrimaryGeneratedColumn() id: number;
  @Column({ name: 'request_id' }) requestId: number;
  @ManyToOne(() => BloodRequest, { nullable: false })
  @JoinColumn({ name: 'request_id' })
  request: Relation<BloodRequest>;
  @Column({ name: 'inventory_id' }) inventoryId: number;
  @ManyToOne(() => BloodInventory, { nullable: false })
  @JoinColumn({ name: 'inventory_id' })
  inventory: Relation<BloodInventory>;
  @Column() units: number;
  @Column({
    type: 'enum',
    enum: HoldStatus,
    enumName: 'hold_status_enum',
    default: HoldStatus.ACTIVE,
  })
  status: HoldStatus;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'ended_at', type: 'timestamptz', nullable: true })
  endedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
