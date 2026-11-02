import { Field, Float, Int, ObjectType } from '@nestjs/graphql';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { Restaurant } from '../restaurants/restaurants.entity.js';
import { COLUMN_LENGTH, EXCHANGE_RATE_COLUMN } from '../utils/constants.js';
import { Currency, WifiSecurity } from '../utils/enums/restaurants.js';
import { MenuTemplate } from '../utils/enums/menu-template.js';
import { decimalTransformer } from '../utils/transformers.js';

/**
 * Settings of a restaurant (1 to 1): money, availability, AR access, brand,
 * menu template and the guests' Wi-Fi. It is created with the restaurant, in
 * the same transaction.
 */
@Entity({ name: 'restaurant_configs' })
@ObjectType()
export class RestaurantConfig {
  @PrimaryGeneratedColumn({ primaryKeyConstraintName: 'PK_restaurant_configs' })
  id: number;

  @Column({ type: 'uuid', unique: true })
  @Field(() => String)
  uuid: string;

  // The one-to-one join column below makes it unique.
  @Column({ name: 'restaurant_id', type: 'integer' })
  restaurantId: number;

  @OneToOne(() => Restaurant, (restaurant) => restaurant.config, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({
    name: 'restaurant_id',
    foreignKeyConstraintName: 'FK_restaurant_configs_restaurant_id',
  })
  restaurant?: Relation<Restaurant>;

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

  // Switched on/off by root; the restaurant also needs an active owner (restaurants.status).
  @Column({ name: 'is_active', type: 'boolean', default: true })
  @Field(() => Boolean)
  isActive: boolean;

  // Root grants 3D (AR) dishes per restaurant; billing happens outside the system.
  @Column({ name: 'ar_dishes_active', type: 'boolean', default: false })
  @Field(() => Boolean)
  arDishesActive: boolean;

  @Column({ name: 'ar_dishes_limit', type: 'integer', default: 0 })
  @Field(() => Int)
  arDishesLimit: number;

  // Accent color of the restaurant's brand: '#RRGGBB'.
  @Column({
    name: 'brand_color',
    type: 'varchar',
    length: COLUMN_LENGTH.HEX_COLOR,
    nullable: true,
  })
  @Field(() => String, { nullable: true })
  brandColor: string | null;

  @Column({
    name: 'menu_template',
    type: 'enum',
    enum: MenuTemplate,
    enumName: 'menu_template_enum',
    default: MenuTemplate.CLASICA,
  })
  @Field(() => MenuTemplate)
  menuTemplate: MenuTemplate;

  // Guests' Wi-Fi printed on the owner's table card. No @Field on purpose: only the owner reads it,
  // through OwnerRestaurant.wifi (OwnerRestaurantResolver); public types never copy it.
  @Column({
    name: 'wifi_ssid',
    type: 'varchar',
    length: COLUMN_LENGTH.WIFI_SSID,
    nullable: true,
  })
  wifiSsid: string | null;

  @Column({
    name: 'wifi_password',
    type: 'varchar',
    length: COLUMN_LENGTH.WIFI_PASSWORD,
    nullable: true,
  })
  wifiPassword: string | null;

  @Column({
    name: 'wifi_security',
    type: 'enum',
    enum: WifiSecurity,
    enumName: 'restaurant_configs_wifi_security_enum',
    default: WifiSecurity.WPA,
  })
  wifiSecurity: WifiSecurity;

  @Column({ name: 'wifi_hidden', type: 'boolean', default: false })
  wifiHidden: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  @Field(() => Date)
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  @Field(() => Date)
  updatedAt: Date;
}
