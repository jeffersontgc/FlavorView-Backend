import { Field, Int, ObjectType } from '@nestjs/graphql';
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
import { Dish } from '../dishes/entity/dishes.entity.js';
import { Restaurant } from '../restaurants/restaurants.entity.js';
import { COLUMN_LENGTH } from '../utils/constants.js';

@Entity({ name: 'categories' })
@Index('IDX_categories_restaurant_id', ['restaurantId'])
// Slugs are unique inside a restaurant; a soft-deleted category frees its slug.
@Index('UQ_categories_restaurant_id_slug', ['restaurantId', 'slug'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@ObjectType()
export class Category {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_categories' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ name: 'restaurant_id', type: 'integer' })
  restaurantId: number;

  @ManyToOne(() => Restaurant, (restaurant) => restaurant.categories, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'restaurant_id',
    foreignKeyConstraintName: 'FK_categories_restaurant_id',
  })
  @Field(() => Restaurant, { nullable: true })
  restaurant?: Relation<Restaurant>;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.SLUG })
  @Field(() => String)
  slug: string;

  @Column({ type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  description: string | null;

  // Lucide icon name (one of CATEGORY_ICONS); the menu templates draw it next to the name.
  @Column({ type: 'varchar', length: COLUMN_LENGTH.ICON, nullable: true })
  @Field(() => String, { nullable: true })
  icon: string | null;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  @Field(() => Int)
  sortOrder: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  @Field(() => Boolean)
  isActive: boolean;

  @OneToMany(() => Dish, (dish) => dish.category)
  @Field(() => [Dish], { nullable: true })
  dishes?: Relation<Dish[]>;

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
