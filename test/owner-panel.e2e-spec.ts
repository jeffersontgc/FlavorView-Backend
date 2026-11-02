import type { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { Category } from '../src/categories/categories.entity.js';
import { Dish } from '../src/dishes/entity/dishes.entity.js';
import { RestaurantConfig } from '../src/restaurant-configs/restaurant-configs.entity.js';
import { Restaurant } from '../src/restaurants/restaurants.entity.js';
import {
  DISH_SCAN_LIMITS,
  RECENT_DISHES_LIMIT,
} from '../src/utils/constants.js';
import { DishScanStatus } from '../src/utils/enums/dish-scans.js';
import {
  createE2eApp,
  errorCodeOf,
  gql,
  resetE2eState,
  signIn,
} from './support/e2e-app.js';
import {
  createCategory,
  createDish,
  createRestaurantWithOwner,
  createRootUser,
  createScan,
  type RestaurantOptions,
} from './support/e2e-database.js';
import { E2E_FILES_BASE_URL } from './support/e2e-env.js';

const UPDATE_MY_RESTAURANT =
  'mutation($args: UpdateMyRestaurantInput!) { updateMyRestaurant(args: $args) { status } }';
const MY_RESTAURANT =
  '{ myRestaurant { config { brandColor arDishesActive arDishesLimit } } }';
const UPDATE_RESTAURANT =
  'mutation($uuid: String!, $args: UpdateRestaurantInput!) { updateRestaurant(uuid: $uuid, args: $args) { status } }';
const MY_AR_QUOTA = '{ myArQuota { active limit used remaining } }';
const MY_MENU_STATS = `{ myMenuStats {
  dishesCount availableDishesCount unavailableDishesCount dishesWithModelCount dishesWithoutImageCount
  categoriesCount hiddenCategoriesCount recentDishes { uuid }
} }`;
const NOTICES =
  '{ myDishScanNotices { scanUuid status stage dishUuid dishName categoryUuid } }';
const UPDATE_CATEGORY =
  'mutation($uuid: String!, $args: UpdateCategoryInput!) { updateCategory(uuid: $uuid, args: $args) { status } }';
const UPDATE_DISH =
  'mutation($uuid: String!, $args: UpdateDishInput!) { updateDish(uuid: $uuid, args: $args) { status } }';
const CREATE_DISH =
  'mutation($args: CreateDishInput!) { createDish(args: $args) { uuid } }';
const MY_DISH =
  'query($uuid: String!) { myDish(uuid: $uuid) { uuid sortOrder options { uuid items { uuid } } } }';
const MY_DISHES = '{ myDishes { items { uuid options { name } } } }';
const UPDATE_OPTION =
  'mutation($uuid: String!, $args: UpdateDishOptionInput!) { updateDishOption(uuid: $uuid, args: $args) { status } }';
const UPDATE_ITEM =
  'mutation($uuid: String!, $args: UpdateDishOptionItemInput!) { updateDishOptionItem(uuid: $uuid, args: $args) { status } }';
const PUBLIC_MENU =
  'query($slug: String!) { publicMenu(slug: $slug) { categories { dishes { uuid modelGlbUrl modelUsdzUrl } } } }';

const GLB_URL = 'https://cdn.example.com/plato.glb';
const USDZ_URL = 'https://cdn.example.com/plato.usdz';

interface Owner {
  restaurant: Restaurant;
  token: string;
  category: Category;
}

describe('Owner panel API (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;

  const givenOwner = async (
    options: RestaurantOptions = {},
  ): Promise<Owner> => {
    const { restaurant, email } = await createRestaurantWithOwner(
      dataSource,
      options,
    );
    const category = await createCategory(dataSource, restaurant.id);
    return { restaurant, token: await signIn(app, email), category };
  };

  const givenRootToken = async (): Promise<string> =>
    signIn(app, (await createRootUser(dataSource)).email);

  beforeAll(async () => {
    app = await createE2eApp();
    dataSource = app.get(DataSource);
  });

  afterEach(async () => {
    await resetE2eState(app);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('brandColor', () => {
    it.each(['#1A2B3C', '#abcdef'])('stores %s', async (brandColor) => {
      const owner = await givenOwner();

      const result = await gql(app, owner.token, UPDATE_MY_RESTAURANT, {
        args: { brandColor },
      });

      expect(result.errors).toBeUndefined();
      expect(
        (await gql(app, owner.token, MY_RESTAURANT)).data?.myRestaurant.config
          .brandColor,
      ).toBe(brandColor);
    });

    it.each(['red', '#12345', '#GGGGGG', '123456', '#1234567', ''])(
      'rejects %j and keeps the stored color',
      async (brandColor) => {
        const owner = await givenOwner({ brandColor: '#000000' });

        const result = await gql(app, owner.token, UPDATE_MY_RESTAURANT, {
          args: { brandColor },
        });

        expect(errorCodeOf(result)).toBe('BAD_REQUEST');
        expect(
          (await gql(app, owner.token, MY_RESTAURANT)).data?.myRestaurant.config
            .brandColor,
        ).toBe('#000000');
      },
    );

    it('clears the color with null', async () => {
      const owner = await givenOwner({ brandColor: '#123456' });

      await gql(app, owner.token, UPDATE_MY_RESTAURANT, {
        args: { brandColor: null },
      });

      expect(
        (await gql(app, owner.token, MY_RESTAURANT)).data?.myRestaurant.config
          .brandColor,
      ).toBeNull();
    });

    it('validates the color root sends too', async () => {
      const owner = await givenOwner();
      const rootToken = await givenRootToken();

      const result = await gql(app, rootToken, UPDATE_RESTAURANT, {
        uuid: owner.restaurant.uuid,
        args: { brandColor: 'blue' },
      });

      expect(errorCodeOf(result)).toBe('BAD_REQUEST');
    });
  });

  describe('AR access', () => {
    it('defaults a restaurant created without the AR fields to inactive with a limit of 0', async () => {
      const [{ id }] = await dataSource.query<Array<{ id: number }>>(
        `INSERT INTO "restaurants" ("uuid", "name", "slug", "currency", "supported_currencies", "exchange_rate")
         VALUES ($1, 'Sin AR', $2, 'NIO', '{NIO}', 1) RETURNING "id"`,
        [uuidv4(), `sin-ar-${uuidv4().slice(0, 8)}`],
      );

      const restaurant = await dataSource
        .getRepository(Restaurant)
        .findOneByOrFail({ id });

      expect(restaurant).toMatchObject({
        arDishesActive: false,
        arDishesLimit: 0,
      });
    });

    it('lets root change the AR switch and limit, which the owner quota reflects', async () => {
      const owner = await givenOwner({
        arDishesActive: false,
        arDishesLimit: 0,
      });
      const rootToken = await givenRootToken();

      const result = await gql(app, rootToken, UPDATE_RESTAURANT, {
        uuid: owner.restaurant.uuid,
        args: { arDishesActive: true, arDishesLimit: 12 },
      });

      expect(result.errors).toBeUndefined();
      expect(
        (await gql(app, owner.token, MY_AR_QUOTA)).data?.myArQuota,
      ).toEqual({
        active: true,
        limit: 12,
        used: 0,
        remaining: 12,
      });
    });

    it('does not let the owner change the AR fields', async () => {
      const owner = await givenOwner({
        arDishesActive: false,
        arDishesLimit: 0,
      });

      const result = await gql(app, owner.token, UPDATE_MY_RESTAURANT, {
        args: { arDishesActive: true, arDishesLimit: 99 },
      });

      expect(result.errors).toBeDefined();
      expect(
        (await gql(app, owner.token, MY_RESTAURANT)).data?.myRestaurant.config,
      ).toMatchObject({
        arDishesActive: false,
        arDishesLimit: 0,
      });
    });

    it('hides the models from the public menu while AR is inactive, without deleting them', async () => {
      const owner = await givenOwner({ arDishesActive: false });
      const dish = await createDish(dataSource, owner.category.id, {
        modelGlbUrl: GLB_URL,
        modelUsdzUrl: USDZ_URL,
      });
      const menuDish = async () =>
        (await gql(app, null, PUBLIC_MENU, { slug: owner.restaurant.slug }))
          .data?.publicMenu.categories[0].dishes[0];

      expect(await menuDish()).toEqual({
        uuid: dish.uuid,
        modelGlbUrl: null,
        modelUsdzUrl: null,
      });

      await dataSource
        .getRepository(RestaurantConfig)
        .update(
          { restaurantId: owner.restaurant.id },
          { arDishesActive: true },
        );

      expect(await menuDish()).toEqual({
        uuid: dish.uuid,
        modelGlbUrl: GLB_URL,
        modelUsdzUrl: USDZ_URL,
      });
    });
  });

  describe('myMenuStats', () => {
    it('counts the live dishes of live categories, hidden categories apart, and lists the latest edits', async () => {
      const owner = await givenOwner();
      const hidden = await createCategory(dataSource, owner.restaurant.id, {
        isActive: false,
      });
      const deleted = await createCategory(dataSource, owner.restaurant.id);
      const visibleDishes = await Promise.all(
        Array.from({ length: 3 }, () =>
          createDish(dataSource, owner.category.id, {
            imageUrl: 'https://cdn.example.com/a.jpg',
          }),
        ),
      );
      await createDish(dataSource, owner.category.id, {
        isAvailable: false,
        imageUrl: '  ',
      });
      await createDish(dataSource, owner.category.id, {
        modelGlbUrl: GLB_URL,
        imageUrl: 'https://cdn.example.com/b.jpg',
      });
      await createDish(dataSource, hidden.id, {
        imageUrl: 'https://cdn.example.com/c.jpg',
      });
      await createDish(dataSource, deleted.id, { modelGlbUrl: GLB_URL });
      await createDish(dataSource, deleted.id, { isAvailable: false });
      await createDish(dataSource, owner.category.id, {
        deletedAt: new Date(),
      });
      await dataSource.getRepository(Category).softDelete({ id: deleted.id });
      // Another restaurant's menu never leaks into these figures.
      const other = await givenOwner();
      await createDish(dataSource, other.category.id);
      // Edited last: comes first in recentDishes.
      await dataSource
        .getRepository(Dish)
        .update({ id: visibleDishes[0].id }, { name: 'Editado' });

      const stats = (await gql(app, owner.token, MY_MENU_STATS)).data
        ?.myMenuStats;

      expect(stats).toMatchObject({
        dishesCount: 6,
        availableDishesCount: 5,
        unavailableDishesCount: 1,
        dishesWithModelCount: 1,
        dishesWithoutImageCount: 1,
        categoriesCount: 2,
        hiddenCategoriesCount: 1,
      });
      expect(stats.recentDishes).toHaveLength(RECENT_DISHES_LIMIT);
      expect(stats.recentDishes[0].uuid).toBe(visibleDishes[0].uuid);
    });

    it('is only for owners', async () => {
      expect(
        errorCodeOf(await gql(app, await givenRootToken(), MY_MENU_STATS)),
      ).toBe('FORBIDDEN');
      expect(errorCodeOf(await gql(app, null, MY_MENU_STATS))).toBe(
        'UNAUTHENTICATED',
      );
    });
  });

  describe('myDishScanNotices', () => {
    const givenScan = (
      owner: Owner,
      dish: Dish,
      status: DishScanStatus,
      createdAt: Date,
    ) =>
      createScan(dataSource, dish, owner.restaurant.id, { status, createdAt });

    const minutesAgo = (minutes: number): Date =>
      new Date(Date.now() - minutes * 60_000);

    it('lists the newest scan of each live dish when it is in progress or ready, newest first, with its stage', async () => {
      const owner = await givenOwner();
      const [ready, processing, superseded, deletedDish] = await Promise.all(
        Array.from({ length: 4 }, () =>
          createDish(dataSource, owner.category.id),
        ),
      );
      const deletedCategory = await createCategory(
        dataSource,
        owner.restaurant.id,
      );
      const dishOfDeletedCategory = await createDish(
        dataSource,
        deletedCategory.id,
      );

      const readyScan = await givenScan(
        owner,
        ready,
        DishScanStatus.READY,
        minutesAgo(1),
      );
      const processingScan = await createScan(
        dataSource,
        processing,
        owner.restaurant.id,
        {
          status: DishScanStatus.PROCESSING,
          createdAt: minutesAgo(5),
          providerProgress: 60,
        },
      );
      // An old ready scan behind a newer applied one is no longer news.
      await givenScan(owner, superseded, DishScanStatus.READY, minutesAgo(30));
      await givenScan(owner, superseded, DishScanStatus.APPLIED, minutesAgo(2));
      await givenScan(owner, deletedDish, DishScanStatus.READY, minutesAgo(1));
      await dataSource.getRepository(Dish).softDelete({ id: deletedDish.id });
      await givenScan(
        owner,
        dishOfDeletedCategory,
        DishScanStatus.READY,
        minutesAgo(1),
      );
      await dataSource
        .getRepository(Category)
        .softDelete({ id: deletedCategory.id });
      const other = await givenOwner();
      await givenScan(
        other,
        await createDish(dataSource, other.category.id),
        DishScanStatus.READY,
        minutesAgo(1),
      );

      const notices = (await gql(app, owner.token, NOTICES)).data
        ?.myDishScanNotices;

      expect(notices).toEqual([
        {
          scanUuid: readyScan.uuid,
          status: 'READY',
          stage: 5,
          dishUuid: ready.uuid,
          dishName: ready.name,
          categoryUuid: owner.category.uuid,
        },
        expect.objectContaining({
          scanUuid: processingScan.uuid,
          status: 'PROCESSING',
          stage: 3,
        }),
      ]);
    });

    it(`lists at most ${DISH_SCAN_LIMITS.MAX_NOTICES} dishes`, async () => {
      const owner = await givenOwner();
      for (let i = 0; i <= DISH_SCAN_LIMITS.MAX_NOTICES; i++) {
        await givenScan(
          owner,
          await createDish(dataSource, owner.category.id),
          DishScanStatus.QUEUED,
          minutesAgo(i),
        );
      }

      expect(
        (await gql(app, owner.token, NOTICES)).data?.myDishScanNotices,
      ).toHaveLength(DISH_SCAN_LIMITS.MAX_NOTICES);
    });

    it('is only for owners', async () => {
      expect(errorCodeOf(await gql(app, await givenRootToken(), NOTICES))).toBe(
        'FORBIDDEN',
      );
    });
  });

  describe("another owner's menu", () => {
    const givenDishWithOption = async (owner: Owner) => {
      const created = await gql(app, owner.token, CREATE_DISH, {
        args: {
          categoryUuid: owner.category.uuid,
          name: 'Nachos',
          price: 150,
          options: [
            { name: 'Salsa', items: [{ name: 'Roja' }, { name: 'Verde' }] },
          ],
        },
      });
      const uuid = created.data?.createDish.uuid as string;
      const detail = (await gql(app, owner.token, MY_DISH, { uuid })).data
        ?.myDish;
      return {
        uuid,
        optionUuid: detail.options[0].uuid as string,
        itemUuid: detail.options[0].items[0].uuid as string,
      };
    };

    it('answers not found to every move or edit of its categories, dishes, options and items, and changes nothing', async () => {
      const ownerA = await givenOwner();
      const ownerB = await givenOwner();
      const dishB = await givenDishWithOption(ownerB);
      const dishA = await givenDishWithOption(ownerA);
      const snapshot = async () => ({
        categories: await dataSource
          .getRepository(Category)
          .find({ order: { id: 'ASC' } }),
        dishes: await dataSource
          .getRepository(Dish)
          .find({ order: { id: 'ASC' } }),
      });
      const before = await snapshot();

      const results = {
        moveCategory: await gql(app, ownerA.token, UPDATE_CATEGORY, {
          uuid: ownerB.category.uuid,
          args: { sortOrder: 9 },
        }),
        moveDish: await gql(app, ownerA.token, UPDATE_DISH, {
          uuid: dishB.uuid,
          args: { sortOrder: 9 },
        }),
        moveOwnDishIntoForeignCategory: await gql(
          app,
          ownerA.token,
          UPDATE_DISH,
          {
            uuid: dishA.uuid,
            args: { categoryUuid: ownerB.category.uuid },
          },
        ),
        moveOption: await gql(app, ownerA.token, UPDATE_OPTION, {
          uuid: dishB.optionUuid,
          args: { sortOrder: 9 },
        }),
        moveItem: await gql(app, ownerA.token, UPDATE_ITEM, {
          uuid: dishB.itemUuid,
          args: { sortOrder: 9 },
        }),
      };

      expect(
        Object.fromEntries(
          Object.entries(results).map(([action, result]) => [
            action,
            errorCodeOf(result),
          ]),
        ),
      ).toEqual({
        moveCategory: 'NOT_FOUND',
        moveDish: 'NOT_FOUND',
        moveOwnDishIntoForeignCategory: 'NOT_FOUND',
        moveOption: 'NOT_FOUND',
        moveItem: 'NOT_FOUND',
      });
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('model URLs', () => {
    const createDishWithModel = (owner: Owner, modelGlbUrl: string) =>
      gql(app, owner.token, CREATE_DISH, {
        args: {
          categoryUuid: owner.category.uuid,
          name: `Plato ${uuidv4().slice(0, 6)}`,
          price: 10,
          modelGlbUrl,
        },
      });

    it.each([
      ['an https URL', GLB_URL],
      [
        'a file of our storage',
        `${E2E_FILES_BASE_URL}/scans/${uuidv4()}/model.glb`,
      ],
    ])('accepts %s', async (_case, url) => {
      const owner = await givenOwner();

      expect((await createDishWithModel(owner, url)).errors).toBeUndefined();
    });

    it.each([
      ['another http host', 'http://evil.example.com/model.glb'],
      [
        'a lookalike of the storage base',
        `${E2E_FILES_BASE_URL}-evil/model.glb`,
      ],
      ['a javascript URL', 'javascript:alert(1)//.glb'],
    ])('rejects %s', async (_case, url) => {
      const owner = await givenOwner();

      const result = await createDishWithModel(owner, url);

      expect(errorCodeOf(result)).toBe('BAD_REQUEST');
      expect(await dataSource.getRepository(Dish).count()).toBe(0);
    });

    it('rejects a foreign http URL on update but keeps an unchanged stored one', async () => {
      const owner = await givenOwner();
      const dish = await createDish(dataSource, owner.category.id, {
        modelGlbUrl: 'http://legacy.example.com/old.glb',
      });

      const rename = await gql(app, owner.token, UPDATE_DISH, {
        uuid: dish.uuid,
        args: {
          name: 'Renombrado',
          modelGlbUrl: 'http://legacy.example.com/old.glb',
        },
      });
      const swap = await gql(app, owner.token, UPDATE_DISH, {
        uuid: dish.uuid,
        args: { modelGlbUrl: 'http://evil.example.com/new.glb' },
      });

      expect(rename.errors).toBeUndefined();
      expect(errorCodeOf(swap)).toBe('BAD_REQUEST');
      expect(
        await dataSource.getRepository(Dish).findOneByOrFail({ id: dish.id }),
      ).toMatchObject({
        name: 'Renombrado',
        modelGlbUrl: 'http://legacy.example.com/old.glb',
      });
    });
  });

  describe('listings', () => {
    it('myDishes returns each dish with its options', async () => {
      const owner = await givenOwner();
      await gql(app, owner.token, CREATE_DISH, {
        args: {
          categoryUuid: owner.category.uuid,
          name: 'Tacos',
          price: 90,
          options: [{ name: 'Tortilla' }, { name: 'Salsa' }],
        },
      });

      const items = (await gql(app, owner.token, MY_DISHES)).data?.myDishes
        .items;

      expect(items).toHaveLength(1);
      expect(
        items[0].options.map((option: { name: string }) => option.name).sort(),
      ).toEqual(['Salsa', 'Tortilla']);
    });

    it('treats an explicit null filter or pagination as omitted', async () => {
      const owner = await givenOwner();
      await createDish(dataSource, owner.category.id);
      const rootToken = await givenRootToken();

      const results = [
        await gql(
          app,
          owner.token,
          '{ myDishes(filter: null, pagination: null) { pageInfo { total } } }',
        ),
        await gql(
          app,
          owner.token,
          '{ myCategories(pagination: null) { pageInfo { total } } }',
        ),
        await gql(
          app,
          rootToken,
          '{ restaurants(filter: null, pagination: null) { pageInfo { total } } }',
        ),
        await gql(
          app,
          rootToken,
          '{ categories(filter: null, pagination: null) { pageInfo { total } } }',
        ),
        await gql(
          app,
          rootToken,
          '{ owners(filter: null, pagination: null) { pageInfo { total } } }',
        ),
      ];

      expect(
        results.map((result) => result.errors?.[0]?.message ?? 'ok'),
      ).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    });

    it('searches restaurants by a literal %, not as a wildcard', async () => {
      const rootToken = await givenRootToken();
      await createRestaurantWithOwner(dataSource);
      const percent = await createRestaurantWithOwner(dataSource);
      await dataSource
        .getRepository(Restaurant)
        .update({ id: percent.restaurant.id }, { name: 'Café 100% local' });

      const result = await gql(
        app,
        rootToken,
        '{ restaurants(filter: { search: "100%" }) { items { uuid } } }',
      );

      expect(result.data?.restaurants.items).toEqual([
        { uuid: percent.restaurant.uuid },
      ]);
    });
  });
});
