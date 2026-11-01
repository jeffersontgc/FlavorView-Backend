import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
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
import {
  COLUMN_LENGTH,
  EXCHANGE_RATE_COLUMN,
} from '../utils/constants.js';
import { Currency, RestaurantStatus, WifiSecurity } from '../utils/enums/restaurants.js';
import { decimalTransformer } from '../utils/transformers.js';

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

  @Column({ name: 'logo_url', type: 'varchar', length: COLUMN_LENGTH.URL, nullable: true })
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

  // Accent color of the restaurant's brand: '#RRGGBB'.
  @Column({
    name: 'brand_color',
    type: 'varchar',
    length: COLUMN_LENGTH.HEX_COLOR,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  brandColor: string | null;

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

  // Root grants 3D (AR) dishes per restaurant; billing happens outside the system.
  @Column({ name: 'ar_dishes_active', type: 'boolean', default: false })
  @Field(() => Boolean)
  arDishesActive: boolean;

  @Column({ name: 'ar_dishes_limit', type: 'integer', default: 0 })
  @Field(() => Int)
  arDishesLimit: number;

  // Currency `price` columns are stored in.
  @Column({ type: 'varchar', length: COLUMN_LENGTH.CURRENCY_CODE })
  @Field(() => Currency)
  currency: Currency;

  @Column({
    name: 'supported_currencies',
    type: 'varchar',
    length: COLUMN_LENGTH.CURRENCY_CODE,
    array: true,
  })
  @Field(() => [Currency])
  supportedCurrencies: Currency[];

  @Column({
    name: 'exchange_rate',
    type: 'numeric',
    ...EXCHANGE_RATE_COLUMN,
    transformer: decimalTransformer,
  })
  @Field(() => Float)
  exchangeRate: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  @Field(() => Boolean)
  isActive: boolean;

  // Inactive while its owner is deactivated (set by the owner deactivation).
  @Column({
    type: 'enum',
    enum: RestaurantStatus,
    default: RestaurantStatus.ACTIVE,
  })
  @Field(() => RestaurantStatus)
  status: RestaurantStatus;

  // Guests' Wi-Fi printed on the owner's table card. No @Field on purpose: only the owner reads it,
  // through Restaurant.wifi (RestaurantResolver); public types never copy it.
  @Column({ name: 'wifi_ssid', type: 'varchar', length: COLUMN_LENGTH.WIFI_SSID, nullable: true })
  wifiSsid: string | null;

  @Column({ name: 'wifi_password', type: 'varchar', length: COLUMN_LENGTH.WIFI_PASSWORD, nullable: true })
  wifiPassword: string | null;

  @Column({ name: 'wifi_security', type: 'enum', enum: WifiSecurity, default: WifiSecurity.WPA })
  wifiSecurity: WifiSecurity;

  @Column({ name: 'wifi_hidden', type: 'boolean', default: false })
  wifiHidden: boolean;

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
