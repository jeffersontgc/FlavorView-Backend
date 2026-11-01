import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Category } from '../../categories/categories.entity.js';
import { COLUMN_LENGTH, MONEY_COLUMN } from '../../utils/constants.js';
import { decimalTransformer } from '../../utils/transformers.js';
import { DishOption } from './dish_options.entity.js';

@Entity({ name: 'dishes' })
@Index('IDX_dishes_category_id', ['categoryId'])
// Slugs are unique inside a category; a soft-deleted dish frees its slug.
@Index('UQ_dishes_category_id_slug', ['categoryId', 'slug'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@ObjectType()
export class Dish {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_dishes' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ name: 'category_id', type: 'integer' })
  categoryId: number;

  @ManyToOne(() => Category, (category) => category.dishes, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'category_id',
    foreignKeyConstraintName: 'FK_dishes_category_id',
  })
  @Field(() => Category, { nullable: true })
  category?: Relation<Category>;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.SLUG })
  @Field(() => String)
  slug: string;

  @Column({ type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  description: string | null;

  // In the restaurant's main currency (`restaurants.currency`).
  @Column({ type: 'numeric', ...MONEY_COLUMN, transformer: decimalTransformer })
  @Field(() => Float)
  price: number;

  @Column({ name: 'image_url', type: 'varchar', length: COLUMN_LENGTH.URL, nullable: true })
  @Field(() => String, { nullable: true, description: 'Main photo: one of imageUrls (null when there is none)' })
  imageUrl: string | null;

  // The photo gallery in the owner's order; `imageUrl` is always one of them.
  @Column({ name: 'image_urls', type: 'text', array: true, default: () => "'{}'" })
  @Field(() => [String], { description: 'Photos in the owner order (at most 5); the main one is imageUrl' })
  imageUrls: string[];

  // .glb model: Android Scene Viewer and the web viewer.
  @Column({
    name: 'model_glb_url',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  modelGlbUrl: string | null;

  // .usdz model: iOS AR Quick Look.
  @Column({
    name: 'model_usdz_url',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  modelUsdzUrl: string | null;

  // Set when the first scan is sent to KIRI; counts against the restaurant's AR limit.
  @Column({ name: 'ar_slot_consumed_at', type: 'timestamptz', nullable: true })
  arSlotConsumedAt: Date | null;

  // Quick "sold out" switch, independent of the soft delete.
  @Column({ name: 'is_available', type: 'boolean', default: true })
  @Field(() => Boolean)
  isAvailable: boolean;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  @Field(() => Int)
  sortOrder: number;

  @OneToMany(() => DishOption, (option) => option.dish)
  @Field(() => [DishOption], { nullable: true })
  options?: Relation<DishOption[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz', nullable: true })
  @Field(() => Date, { nullable: true })
  deletedAt: Date | null;
}
