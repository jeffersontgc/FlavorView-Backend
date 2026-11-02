import { NestFactory } from '@nestjs/core';
import {
  GraphQLSchemaBuilderModule,
  GraphQLSchemaFactory,
} from '@nestjs/graphql';
import type { GraphQLObjectType, GraphQLSchema } from 'graphql';
import { v4 as uuidv4 } from 'uuid';
import { Category } from '../../categories/categories.entity.js';
import { Dish } from '../../dishes/entity/dishes.entity.js';
import { ConsoleResolver } from '../../console/resolvers/console.resolver.js';
import { OwnerRestaurantResolver } from '../../restaurants/resolvers/owner-restaurant.resolver.js';
import { RestaurantResolver } from '../../restaurants/resolvers/restaurant.resolver.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../../restaurants/restaurants.entity.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import {
  Currency,
  RestaurantStatus,
  WifiSecurity,
} from '../../utils/enums/restaurants.js';
import { MenuResolver } from '../resolvers/menu.resolver.js';
import { toPublicMenu } from './to-public-menu.js';

const WIFI_SSID = 'Clientes La Terraza';
const WIFI_PASSWORD = 'p;a:s,s"w\\ord-secreta';

const restaurant = Object.assign(new Restaurant(), {
  id: 1,
  uuid: uuidv4(),
  name: 'La Terraza',
  slug: 'la-terraza',
  logoUrl: null,
  coverImageUrl: null,
  address: null,
  city: null,
  country: null,
  phone: null,
  status: RestaurantStatus.ACTIVE,
  config: Object.assign(new RestaurantConfig(), {
    brandColor: '#1F4E5F',
    currency: Currency.NIO,
    supportedCurrencies: [Currency.NIO],
    exchangeRate: 36.6,
    isActive: true,
    arDishesActive: false,
    arDishesLimit: 0,
    menuTemplate: MenuTemplate.CLASICA,
    wifiSsid: WIFI_SSID,
    wifiPassword: WIFI_PASSWORD,
    wifiSecurity: WifiSecurity.WPA,
    wifiHidden: false,
    updatedAt: new Date('2026-09-01T10:00:00.000Z'),
  }),
  updatedAt: new Date('2026-10-01T10:00:00.000Z'),
});

const buildSchema = async (): Promise<GraphQLSchema> => {
  const app = await NestFactory.create(GraphQLSchemaBuilderModule, {
    logger: false,
  });
  await app.init();
  const schema = await app
    .get(GraphQLSchemaFactory)
    .create([
      MenuResolver,
      ConsoleResolver,
      RestaurantResolver,
      OwnerRestaurantResolver,
    ]);
  await app.close();
  return schema;
};

const fieldNamesOf = (schema: GraphQLSchema, typeName: string): string[] => {
  const type = schema.getType(typeName);
  // Duck typing: the schema comes from Nest's own copy of graphql (instanceof checks fail across copies)
  return type && 'getFields' in type
    ? Object.keys((type as GraphQLObjectType).getFields())
    : [];
};

const hasWifiField = (schema: GraphQLSchema, typeName: string): boolean =>
  fieldNamesOf(schema, typeName).some((field) =>
    field.toLowerCase().includes('wifi'),
  );

describe('the guests Wi-Fi never reaches public or root data', () => {
  let schema: GraphQLSchema;

  beforeAll(async () => {
    schema = await buildSchema();
  });

  it('is not copied into the public menu', () => {
    const menu = JSON.stringify(
      toPublicMenu(restaurant, [], [], MenuTemplate.CLASICA, null),
    );

    expect(menu).not.toContain(WIFI_SSID);
    expect(menu).not.toContain(WIFI_PASSWORD);
    expect(menu.toLowerCase()).not.toContain('wifi');
  });

  it('is not a field of the public menu types', () => {
    const publicTypes = Object.keys(schema.getTypeMap()).filter((name) =>
      name.startsWith('PublicMenu'),
    );

    expect(publicTypes).toContain('PublicMenu');
    expect(
      publicTypes.filter((typeName) => hasWifiField(schema, typeName)),
    ).toEqual([]);
  });

  it('is not a field of Restaurant, the type of the console listing, dashboard and root queries', () => {
    expect(hasWifiField(schema, 'Restaurant')).toBe(false);
    expect(hasWifiField(schema, 'RestaurantSummary')).toBe(false);
    expect(String(schema.getQueryType()?.getFields().restaurants.type)).toBe(
      'PaginatedRestaurants!',
    );
    expect(String(schema.getQueryType()?.getFields().restaurant.type)).toBe(
      'Restaurant!',
    );
  });

  it('is only on the owner type returned by myRestaurant', () => {
    expect(String(schema.getQueryType()?.getFields().myRestaurant.type)).toBe(
      'OwnerRestaurant!',
    );
    expect(fieldNamesOf(schema, 'OwnerRestaurant')).toContain('wifi');
  });
});

describe('toPublicMenu', () => {
  const category = Object.assign(new Category(), {
    id: 1,
    uuid: uuidv4(),
    name: 'Entradas',
    slug: 'entradas',
    description: null,
    icon: 'salad',
    updatedAt: new Date('2026-09-02T10:00:00.000Z'),
  });
  const buildDish = (id: number, name: string) =>
    Object.assign(new Dish(), {
      id,
      uuid: uuidv4(),
      categoryId: category.id,
      name,
      slug: name.toLowerCase(),
      description: null,
      price: 100,
      imageUrl: null,
      imageUrls: [],
      modelGlbUrl: null,
      modelUsdzUrl: null,
      isAvailable: true,
      updatedAt: new Date('2026-09-03T10:00:00.000Z'),
      options: [],
    });

  it('carries the template, the featured dish and the category icon', () => {
    const [nachos] = [buildDish(1, 'Nachos')];

    const menu = toPublicMenu(
      restaurant,
      [category],
      [nachos],
      MenuTemplate.IMPACTO,
      nachos.uuid,
    );

    expect(menu).toMatchObject({
      menuTemplate: MenuTemplate.IMPACTO,
      featuredDishUuid: nachos.uuid,
      brandColor: '#1F4E5F',
    });
    expect(menu.categories[0].icon).toBe('salad');
  });

  it('does not expose the availability flag of a dish: the unavailable ones are filtered upstream', () => {
    const menu = toPublicMenu(
      restaurant,
      [category],
      [buildDish(1, 'Nachos')],
      MenuTemplate.CLASICA,
      null,
    );

    expect(menu.categories[0].dishes[0]).not.toHaveProperty('isAvailable');
  });

  // The brief asked toPublicMenu to drop isAvailable = false dishes and hide emptied categories. The code does it
  // elsewhere (DishesService.findForMenu filters in SQL, the web app hides empty sections): see the F1 report.
  it('keeps a category without dishes, with an empty list (the web app hides empty sections)', () => {
    const menu = toPublicMenu(
      restaurant,
      [category],
      [],
      MenuTemplate.CLASICA,
      null,
    );

    expect(menu.categories).toEqual([
      expect.objectContaining({ slug: 'entradas', dishes: [] }),
    ]);
  });
});
