import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { ScanRing } from '../utils/enums/dish-scans.js';
import { DishScan } from './dish-scans.entity.js';

// One row per capture photo of a scan: keeps the ring of each index and is the
// source of `dish_scans.photos_count`.
@Entity({ name: 'dish_scan_photos' })
@Index('UQ_dish_scan_photos_scan_id_index', ['scanId', 'index'], {
  unique: true,
})
export class DishScanPhoto {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_dish_scan_photos' })
  id: number;

  @Column({ name: 'scan_id', type: 'integer' })
  scanId: number;

  @ManyToOne(() => DishScan, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'scan_id',
    foreignKeyConstraintName: 'FK_dish_scan_photos_scan_id',
  })
  scan?: Relation<DishScan>;

  @Column({ type: 'integer' })
  index: number;

  @Column({ type: 'enum', enum: ScanRing })
  ring: ScanRing;

  @Column({ name: 'uploaded_at', type: 'timestamptz', default: () => 'now()' })
  uploadedAt: Date;
}
