import { NestFactory } from '@nestjs/core';
import { GraphQLSchemaBuilderModule, GraphQLSchemaFactory } from '@nestjs/graphql';
import type { GraphQLInputObjectType, GraphQLSchema } from 'graphql';
import { CategoriesResolver } from '../../categories/resolvers/categories.resolve.js';
import { RestaurantResolver } from '../../restaurants/resolvers/restaurant.resolver.js';

const buildSchema = async (): Promise<GraphQLSchema> => {
  const app = await NestFactory.create(GraphQLSchemaBuilderModule, { logger: false });
  await app.init();
  const schema = await app.get(GraphQLSchemaFactory).create([RestaurantResolver, CategoriesResolver]);
  await app.close();
  return schema;
};

describe('isActive input defaults', () => {
  let schema: GraphQLSchema;

  beforeAll(async () => {
    schema = await buildSchema();
  });

  const getIsActiveField = (typeName: string) =>
    (schema.getType(typeName) as GraphQLInputObjectType).getFields().isActive;

  it.each(['UpdateRestaurantInput', 'UpdateCategoryInput', 'CreateRestaurantInput', 'CreateCategoryInput'])(
    '%s.isActive has no default, so an update without it cannot reactivate',
    (typeName) => {
      expect(getIsActiveField(typeName).defaultValue).toBeUndefined();
    },
  );
});
