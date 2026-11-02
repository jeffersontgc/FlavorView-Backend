import bcrypt from 'bcrypt';
import type { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Category } from '../../src/categories/categories.entity.js';
import { DishScanPhoto } from '../../src/dish-scans/dish-scan-photos.entity.js';
import { DishScan } from '../../src/dish-scans/dish-scans.entity.js';
import { Dish } from '../../src/dishes/entity/dishes.entity.js';
import { RestaurantConfig } from '../../src/restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../../src/restaurants/restaurants.entity.js';
import { Role as RoleEntity } from '../../src/roles/roles.entity.js';
import { User } from '../../src/users/users.entity.js';
import { DishScanStatus, ScanRing } from '../../src/utils/enums/dish-scans.js';
import { Currency } from '../../src/utils/enums/restaurants.js';
import { Role } from '../../src/utils/roles.js';

// Every table the tests write to; roles and migrations stay.
const DATA_TABLES = [
  'analytics_events',
  'user_sessions',
  'dish_scan_photos',
  'dish_scans',
  'dish_option_items',
  'dish_options',
  'dishes',
  'categories',
  'users',
  'restaurant_configs',
  'restaurants',
];

// Cheap on purpose: bcrypt.compare reads the cost from the hash.
const TEST_HASH_ROUNDS = 4;
export const TEST_PASSWORD = 'E2e-Password-123';
let cachedPasswordHash: Promise<string> | undefined;
const getPasswordHash = (): Promise<string> => {
  cachedPasswordHash ??= bcrypt.hash(TEST_PASSWORD, TEST_HASH_ROUNDS);
  return cachedPasswordHash;
};

export const truncateTestData = async (
  dataSource: DataSource,
): Promise<void> => {
  await dataSource.query(
    `TRUNCATE ${DATA_TABLES.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
};

export interface RestaurantOptions {
  arDishesActive?: boolean;
  arDishesLimit?: number;
  brandColor?: string | null;
}

export interface SeededOwner {
  restaurant: Restaurant;
  config: RestaurantConfig;
  user: User;
  email: string;
}

const uniqueSuffix = (): string => uuidv4().slice(0, 8);

const findRoleId = async (
  dataSource: DataSource,
  role: Role,
): Promise<number> => {
  const found = await dataSource
    .getRepository(RoleEntity)
    .findOneByOrFail({ value: role });
  return found.id;
};

export const createRestaurantWithOwner = async (
  dataSource: DataSource,
  options: RestaurantOptions = {},
): Promise<SeededOwner> => {
  const suffix = uniqueSuffix();
  const restaurant = await dataSource.getRepository(Restaurant).save(
    dataSource.getRepository(Restaurant).create({
      uuid: uuidv4(),
      name: `E2E ${suffix}`,
      slug: `e2e-${suffix}`,
    }),
  );
  const config = await dataSource.getRepository(RestaurantConfig).save(
    dataSource.getRepository(RestaurantConfig).create({
      uuid: uuidv4(),
      restaurantId: restaurant.id,
      currency: Currency.NIO,
      supportedCurrencies: [Currency.NIO, Currency.USD],
      exchangeRate: 36.6,
      arDishesActive: options.arDishesActive ?? true,
      arDishesLimit: options.arDishesLimit ?? 10,
      brandColor: options.brandColor ?? null,
    }),
  );
  const email = `owner-${suffix}@e2e.test`;
  const user = await dataSource.getRepository(User).save(
    dataSource.getRepository(User).create({
      uuid: uuidv4(),
      restaurantId: restaurant.id,
      roleId: await findRoleId(dataSource, Role.OWNER),
      firstName: 'Owner',
      lastName: suffix,
      email,
      passwordHash: await getPasswordHash(),
    }),
  );
  return { restaurant, config, user, email };
};

export const createRootUser = async (
  dataSource: DataSource,
): Promise<{ user: User; email: string }> => {
  const email = `root-${uniqueSuffix()}@e2e.test`;
  const user = await dataSource.getRepository(User).save(
    dataSource.getRepository(User).create({
      uuid: uuidv4(),
      restaurantId: null,
      roleId: await findRoleId(dataSource, Role.ROOT),
      firstName: 'Root',
      lastName: 'E2E',
      email,
      passwordHash: await getPasswordHash(),
    }),
  );
  return { user, email };
};

export const createCategory = (
  dataSource: DataSource,
  restaurantId: number,
  fields: Partial<Category> = {},
): Promise<Category> => {
  const suffix = uniqueSuffix();
  return dataSource.getRepository(Category).save(
    dataSource.getRepository(Category).create({
      uuid: uuidv4(),
      restaurantId,
      name: `Categoría ${suffix}`,
      slug: `categoria-${suffix}`,
      ...fields,
    }),
  );
};

export const createDish = (
  dataSource: DataSource,
  categoryId: number,
  fields: Partial<Dish> = {},
): Promise<Dish> => {
  const suffix = uniqueSuffix();
  return dataSource.getRepository(Dish).save(
    dataSource.getRepository(Dish).create({
      uuid: uuidv4(),
      categoryId,
      name: `Plato ${suffix}`,
      slug: `plato-${suffix}`,
      price: 100,
      ...fields,
    }),
  );
};

// A scan row as the lifecycle would leave it (the tests jump straight to a status).
export const createScan = (
  dataSource: DataSource,
  dish: Dish,
  restaurantId: number,
  fields: Partial<DishScan> = {},
) =>
  dataSource.getRepository(DishScan).save(
    dataSource.getRepository(DishScan).create({
      uuid: uuidv4(),
      dishId: dish.id,
      restaurantId,
      status: DishScanStatus.CAPTURING,
      ...fields,
    }),
  );

// Photo rows 0..count-1 (what the upload endpoint writes), and the count on the scan.
export const addScanPhotoRows = async (
  dataSource: DataSource,
  scan: DishScan,
  count: number,
): Promise<void> => {
  await dataSource.getRepository(DishScanPhoto).insert(
    Array.from({ length: count }, (_, index) => ({
      scanId: scan.id,
      index,
      ring: ScanRing.LOW,
    })),
  );
  await dataSource
    .getRepository(DishScan)
    .update({ id: scan.id }, { photosCount: count });
};

export const findScan = (
  dataSource: DataSource,
  uuid: string,
): Promise<DishScan> =>
  dataSource
    .getRepository(DishScan)
    .findOneOrFail({ where: { uuid }, withDeleted: true });

export const findDish = (dataSource: DataSource, id: number): Promise<Dish> =>
  dataSource
    .getRepository(Dish)
    .findOneOrFail({ where: { id }, withDeleted: true });
