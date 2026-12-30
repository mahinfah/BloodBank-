import type { Point } from 'typeorm';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  Index,
} from 'typeorm';

@Entity('hospitals')
@Unique('uq_hospitals_license', ['licenseNo'])
@Index('idx_hospitals_location', ['location'], { spatial: true })
export class Hospital {
  @PrimaryGeneratedColumn() id: number;
  @Column({ length: 150 }) name: string;
  @Column({ length: 255 }) address: string;
  @Column({ length: 100 }) city: string;
  @Column({ length: 20 }) phone: string;
  @Column({ name: 'license_no', length: 100 }) licenseNo: string;
  @Column({ name: 'is_verified', default: false }) isVerified: boolean;
  @Column({
    type: 'geography',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  location: Point | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
