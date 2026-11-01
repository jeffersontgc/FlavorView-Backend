import { NestFactory } from '@nestjs/core';
import { GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import type { GraphQLObjectType, GraphQLSchema } from 'graphql';
import { v4 as uuidv4 } from 'uuid';
import { ConsoleResolver } from '../../console/resolvers/console.resolver.js';
import { OwnerRestaurantResolver } from '../../restaurants/resolvers/owner-restaurant.resolver.js';
import { RestaurantResolver } from '../../restaurants/resolvers/restaurant.resolver.js';
import { Restaurant } from '../../restaurants/restaurants.entity.js';
import { Currency, RestaurantStatus, WifiSecurity } from '../../utils/enums/restaurants.js';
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
  brandColor: '#1F4E5F',
  currency: Currency.NIO,
  supportedCurrencies: [Currency.NIO],
  exchangeRate: 36.6,
  isActive: true,
  status: RestaurantStatus.ACTIVE,
  arDishesActive: false,
  arDishesLimit: 0,
  wifiSsid: WIFI_SSID,
  wifiPassword: WIFI_PASSWORD,
  wifiSecurity: WifiSecurity.WPA,
  wifiHidden: false,
  updatedAt: new Date('2026-10-01T10:00:00.000Z'),
});

const buildSchema = async (): Promise<GraphQLSchema> => {
  const app = await NestFactory.create(GraphQLSchemaBuilderModule, { logger: false });
  await app.init();
  const schema = await app
    .get(GraphQLSchemaFactory)
    .create([MenuResolver, ConsoleResolver, RestaurantResolver, OwnerRestaurantResolver]);
  await app.close();
  return schema;
};

const fieldNamesOf = (schema: GraphQLSchema, typeName: string): string[] => {
  const type = schema.getType(typeName);
  // Duck typing: the schema comes from Nest's own copy of graphql (instanceof checks fail across copies)
  return type && 'getFields' in type ? Object.keys((type as GraphQLObjectType).getFields()) : [];
};

const hasWifiField = (schema: GraphQLSchema, typeName: string): boolean =>
  fieldNamesOf(schema, typeName).some((field) => field.toLowerCase().includes('wifi'));

describe('the guests Wi-Fi never reaches public or root data', () => {
  let schema: GraphQLSchema;

  beforeAll(async () => {
    schema = await buildSchema();
  });

  it('is not copied into the public menu', () => {
    const menu = JSON.stringify(toPublicMenu(restaurant, [], []));

    expect(menu).not.toContain(WIFI_SSID);
    expect(menu).not.toContain(WIFI_PASSWORD);
    expect(menu.toLowerCase()).not.toContain('wifi');
  });

  it('is not a field of the public menu types', () => {
    const publicTypes = Object.keys(schema.getTypeMap()).filter((name) => name.startsWith('PublicMenu'));

    expect(publicTypes).toContain('PublicMenu');
    expect(publicTypes.filter((typeName) => hasWifiField(schema, typeName))).toEqual([]);
  });

  it('is not a field of Restaurant, the type of the console listing, dashboard and root queries', () => {
    expect(hasWifiField(schema, 'Restaurant')).toBe(false);
    expect(hasWifiField(schema, 'RestaurantSummary')).toBe(false);
    expect(String(schema.getQueryType()?.getFields().restaurants.type)).toBe('PaginatedRestaurants!');
    expect(String(schema.getQueryType()?.getFields().restaurant.type)).toBe('Restaurant!');
  });

  it('is only on the owner type returned by myRestaurant', () => {
    expect(String(schema.getQueryType()?.getFields().myRestaurant.type)).toBe('OwnerRestaurant!');
    expect(fieldNamesOf(schema, 'OwnerRestaurant')).toContain('wifi');
  });
});
