import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Dish } from '../dishes/entity/dishes.entity.js';
import { Restaurant } from '../restaurants/restaurants.entity.js';
import { COLUMN_LENGTH } from '../utils/constants.js';
import {
  ACTIVE_DISH_SCAN_STATUSES,
  DishScanStatus,
  WORKER_DISH_SCAN_STATUSES,
} from '../utils/enums/dish-scans.js';
import { decimalTransformer } from '../utils/transformers.js';

export const DEFAULT_PLATE_DIAMETER_CM = 27;
export const DEFAULT_SCAN_PROVIDER = 'kiri';

const ACTIVE_STATUSES_SQL = ACTIVE_DISH_SCAN_STATUSES.map(
  (status) => `'${status}'`,
).join(', ');

const WORKER_STATUSES_SQL = WORKER_DISH_SCAN_STATUSES.map(
  (status) => `'${status}'`,
).join(', ');

@ObjectType()
@Entity({ name: 'dish_scans' })
@Index('IDX_dish_scans_dish_id', ['dishId'])
@Index('IDX_dish_scans_restaurant_id', ['restaurantId'])
// One scan per dish may be in flight; finished, failed or discarded ones pile up as history.
@Index('UQ_dish_scans_dish_id_active', ['dishId'], {
  unique: true,
  where: `"status" IN (${ACTIVE_STATUSES_SQL}) AND "deleted_at" IS NULL`,
})
// The worker's claim query and the KIRI webhook lookup.
@Index('IDX_dish_scans_worker_due', ['nextAttemptAt'], {
  where: `"status" IN (${WORKER_STATUSES_SQL}) AND "deleted_at" IS NULL`,
})
@Index('IDX_dish_scans_provider_job_id', ['providerJobId'], {
  where: '"provider_job_id" IS NOT NULL',
})
export class DishScan {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_dish_scans' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ name: 'dish_id', type: 'integer' })
  dishId: number;

  @ManyToOne(() => Dish, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'dish_id',
    foreignKeyConstraintName: 'FK_dish_scans_dish_id',
  })
  dish?: Relation<Dish>;

  // Denormalized from the dish: the owner-scope check needs no join.
  @Column({ name: 'restaurant_id', type: 'integer' })
  restaurantId: number;

  @ManyToOne(() => Restaurant, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'restaurant_id',
    foreignKeyConstraintName: 'FK_dish_scans_restaurant_id',
  })
  restaurant?: Relation<Restaurant>;

  @Column({
    type: 'enum',
    enum: DishScanStatus,
    default: DishScanStatus.CAPTURING,
  })
  @Field(() => DishScanStatus)
  status: DishScanStatus;

  @Column({ type: 'varchar', length: 50, default: DEFAULT_SCAN_PROVIDER })
  provider: string;

  @Column({
    name: 'provider_job_id',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  providerJobId: string | null;

  @Column({ name: 'photos_count', type: 'integer', default: 0 })
  @Field(() => Int)
  photosCount: number;

  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  @Field(() => Float)
  coverage: number;

  @Column({
    name: 'plate_diameter_cm',
    type: 'numeric',
    precision: 4,
    scale: 1,
    default: DEFAULT_PLATE_DIAMETER_CM,
    transformer: decimalTransformer,
  })
  @Field(() => Float)
  plateDiameterCm: number;

  @Column({
    name: 'glb_key',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  glbKey: string | null;

  @Column({
    name: 'usdz_key',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  usdzKey: string | null;

  @Column({ name: 'size_bytes', type: 'integer', nullable: true })
  @Field(() => Int, { nullable: true })
  sizeBytes: number | null;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  failureReason: string | null;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil: Date | null;

  // When the provider job was created: the 2 h timeout and stage 3 count from it.
  @Column({
    name: 'processing_started_at',
    type: 'timestamptz',
    nullable: true,
  })
  processingStartedAt: Date | null;

  // 0-100, only when the provider reports one.
  @Column({ name: 'provider_progress', type: 'smallint', nullable: true })
  providerProgress: number | null;

  @Column({ name: 'submitted_at', type: 'timestamptz', nullable: true })
  @Field(() => Date, { nullable: true })
  submittedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  deletedAt: Date | null;
}
