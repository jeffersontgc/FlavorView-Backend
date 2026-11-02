import { Field, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  OneToMany,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Category } from '../categories/categories.entity.js';
import { User } from '../users/users.entity.js';
import { RestaurantConfig } from '../restaurant-configs/restaurant-configs.entity.js';
import { COLUMN_LENGTH } from '../utils/constants.js';
import { RestaurantStatus } from '../utils/enums/restaurants.js';

@Entity({ name: 'restaurants' })
// Partial: a soft-deleted restaurant frees its slug.
@Index('UQ_restaurants_slug', ['slug'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@ObjectType()
export class Restaurant {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_restaurants' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.NAME })
  @Field(() => String)
  name: string;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.SLUG })
  @Field(() => String)
  slug: string;

  @Column({
    name: 'logo_url',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  logoUrl: string | null;

  @Column({
    name: 'cover_image_url',
    type: 'varchar',
    length: COLUMN_LENGTH.URL,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  coverImageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  @Field(() => String, { nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.LOCATION, nullable: true })
  @Field(() => String, { nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.LOCATION, nullable: true })
  @Field(() => String, { nullable: true })
  country: string | null;

  @Column({ type: 'varchar', length: COLUMN_LENGTH.PHONE, nullable: true })
  @Field(() => String, { nullable: true })
  phone: string | null;

  // Inactive while its owner is deactivated (set by the owner deactivation).
  @Column({
    type: 'enum',
    enum: RestaurantStatus,
    default: RestaurantStatus.ACTIVE,
  })
  @Field(() => RestaurantStatus)
  status: RestaurantStatus;

  // Inverse side: the foreign key (restaurant_configs.restaurant_id) lives on the config.
  // Always created with the restaurant, so it exists whenever it is loaded.
  @OneToOne(() => RestaurantConfig, (config) => config.restaurant)
  @Field(() => RestaurantConfig)
  config: Relation<RestaurantConfig>;

  // Inverse side: the foreign key (users.restaurant_id) lives on the user.
  @OneToOne(() => User, (user) => user.restaurant)
  @Field(() => User, { nullable: true })
  owner?: Relation<User>;

  @OneToMany(() => Category, (category) => category.restaurant)
  @Field(() => [Category], { nullable: true })
  categories?: Relation<Category[]>;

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
