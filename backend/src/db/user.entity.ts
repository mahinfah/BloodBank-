import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Unique,
} from 'typeorm';
import { Role } from './enums/index.js';

@Entity('users')
@Unique('uq_users_email', ['email'])
@Unique('uq_users_phone', ['phone'])
export class User {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 100 }) name: string;
  @Column({ length: 255 }) email: string;
  @Column({ length: 20 }) phone: string;
  @Column({ name: 'password_hash', length: 255, select: false })
  passwordHash: string;
  @Column({ type: 'enum', enum: Role, enumName: 'role_enum' }) role: Role;
  @Column({ name: 'is_active', default: true }) isActive: boolean;
  @Column({ name: 'phone_verified_at', type: 'timestamptz', nullable: true })
  phoneVerifiedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
