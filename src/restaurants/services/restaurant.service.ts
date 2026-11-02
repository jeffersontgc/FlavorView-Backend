import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import type { PaginationInput } from '../../common/dto/pagination.input.js';
import { Dish } from '../../dishes/entity/dishes.entity.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { runInTransaction } from '../../database/utils/run-in-transaction.js';
import { UsersService } from '../../users/services/users.service.js';
import { FileStorage } from '../../storage/file-storage.js';
import { RESTAURANT_MESSAGES } from '../../utils/constants.js';
import {
  type Currency,
  RestaurantState,
  RestaurantStatus,
} from '../../utils/enums/restaurants.js';
import { assertNoNullFields } from '../../utils/helpers.js';
import {
  formatResponse,
  getSkip,
  sanitizeSearchTerm,
} from '../../utils/pagination.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import { buildUniqueSlug } from '../../utils/utils.js';
import type { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
import type { RestaurantsFilterInput } from '../dto/restaurants-filter.input.js';
import type { UpdateMyRestaurantInput } from '../dto/update-my-restaurant.input.js';
import type { UpdateRestaurantInput } from '../dto/update-restaurant.input.js';
import { toWifiColumns } from '../utils/restaurant-wifi.js';
import { splitRestaurantInput } from '../utils/split-restaurant-input.js';
import type { PaginatedRestaurants } from '../models/paginated-restaurants.model.js';
import type { ArQuota } from '../models/ar-quota.model.js';
import { Restaurant } from '../restaurants.entity.js';

// Columns that are NOT NULL: an update may omit them, never send them as null.
const REQUIRED_FIELDS = [
  'name',
  'currency',
  'supportedCurrencies',
  'exchangeRate',
  'isActive',
  'arDishesActive',
  'arDishesLimit',
] as const satisfies readonly (keyof UpdateRestaurantInput)[];

// A restaurant is "active" when switched on (its config) and its owner is active; any other one is "inactive".
// Queries using it join `restaurant.config` as `config`.
const ACTIVE_CONDITION =
  'config.isActive = true AND restaurant.status = :active';

const HTTPS_PREFIX = 'https://';

// A menu in the public index (sitemap): its link, its latest change and its cover.
export type ServingMenuRef = {
  slug: string;
  updatedAt: Date;
  coverImageUrl: string | null;
};

const assertCurrencySupported = (
  currency: Currency,
  supportedCurrencies: Currency[],
): void => {
  if (!supportedCurrencies.includes(currency)) {
    throw new BadRequestException(RESTAURANT_MESSAGES.CURRENCY_NOT_SUPPORTED);
  }
};

@Injectable()
export class RestaurantService {
  constructor(
    @InjectRepository(Restaurant)
    private readonly restaurantRepo: Repository<Restaurant>,
    @InjectRepository(Dish)
    private readonly dishRepo: Repository<Dish>,
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
    private readonly restaurantConfigsService: RestaurantConfigsService,
    private readonly storage: FileStorage,
  ) {}

  // A logo or cover URL is https, or one of our own stored images (http on localhost in development).
  private assertImageUrlsAllowed(
    args: Pick<UpdateRestaurantInput, 'logoUrl' | 'coverImageUrl'>,
  ): void {
    const isAllowed = (url: string) =>
      url.startsWith(HTTPS_PREFIX) || this.storage.isPublicUrl(url);
    if (
      [args.logoUrl, args.coverImageUrl].some((url) => url && !isAllowed(url))
    ) {
      throw new BadRequestException(RESTAURANT_MESSAGES.IMAGE_URL_NOT_ALLOWED);
    }
  }

  /**
   * Creates the restaurant together with its owner account, in one
   * transaction: both are created or neither (e.g. a taken email leaves no
   * restaurant behind), so a restaurant never exists without an owner.
   */
  async create(args: CreateRestaurantInput): Promise<SuccessReponse> {
    const { owner, ...restaurantData } = args;
    const { restaurantFields, configFields } =
      splitRestaurantInput(restaurantData);
    this.assertImageUrlsAllowed(restaurantFields);
    assertCurrencySupported(
      configFields.currency,
      configFields.supportedCurrencies,
    );

    const uuid = uuidv4();
    const slug = restaurantFields.slug
      ? await this.assertSlugAvailable(restaurantFields.slug)
      : await buildUniqueSlug(restaurantFields.name, uuid, (slug) =>
          this.isSlugTaken(slug),
        );

    await runInTransaction(this.dataSource, async (manager) => {
      const restaurant = await manager.save(
        manager.create(Restaurant, { ...restaurantFields, uuid, slug }),
      );
      // Every restaurant is born with its config: both are saved or neither.
      await manager.save(
        manager.create(RestaurantConfig, {
          ...configFields,
          uuid: uuidv4(),
          restaurantId: restaurant.id,
        }),
      );
      await this.usersService.createOwner(owner, restaurant, manager);
    });

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Deactivates (or reactivates) a restaurant's owner and, in the same
   * transaction, its restaurant: a restaurant has exactly one owner, so it is
   * inactive exactly while that owner is. Returns the owner's uuid.
   */
  async setOwnerActive(
    ownerUuid: string,
    isActive: boolean,
  ): Promise<SuccessReponse> {
    await runInTransaction(this.dataSource, async (manager) => {
      const owner = await this.usersService.setOwnerActive(
        ownerUuid,
        isActive,
        manager,
      );
      if (owner.restaurantId === null) return;
      await manager.update(
        Restaurant,
        { id: owner.restaurantId },
        {
          status: isActive
            ? RestaurantStatus.ACTIVE
            : RestaurantStatus.INACTIVE,
        },
      );
    });

    return { status: RESPONSE_STATUS.OK, uuid: ownerUuid };
  }

  async findByUuid(uuid: string): Promise<Restaurant> {
    const restaurant = await this.restaurantRepo.findOne({
      where: { uuid },
      relations: { owner: true, config: true },
    });
    if (!restaurant) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
    return restaurant;
  }

  /**
   * Root console listing, newest first, with each owner loaded in the same
   * query. Deleted restaurants are excluded by the query builder.
   */
  async findPage(
    { search, state }: RestaurantsFilterInput,
    { page, take }: PaginationInput,
  ): Promise<PaginatedRestaurants> {
    const query = this.restaurantRepo
      .createQueryBuilder('restaurant')
      .leftJoinAndSelect('restaurant.owner', 'owner')
      .leftJoinAndSelect('restaurant.config', 'config');

    if (search) {
      query.andWhere(`restaurant.name ILIKE :search ESCAPE '\\'`, {
        search: `%${sanitizeSearchTerm(search)}%`,
      });
    }
    if (state) {
      query.andWhere(
        state === RestaurantState.ACTIVE
          ? ACTIVE_CONDITION
          : `NOT (${ACTIVE_CONDITION})`,
        { active: RestaurantStatus.ACTIVE },
      );
    }

    const [items, total] = await query
      .orderBy('restaurant.createdAt', 'DESC')
      .addOrderBy('restaurant.id', 'DESC')
      .skip(getSkip(take, page))
      .take(take)
      .getManyAndCount();

    return { items, pageInfo: formatResponse(page, take, total) };
  }

  // Live restaurants split by the active definition, in one COUNT query.
  async countByState(): Promise<{ active: number; inactive: number }> {
    const counts = await this.restaurantRepo
      .createQueryBuilder('restaurant')
      .innerJoin('restaurant.config', 'config')
      .select(`COUNT(*) FILTER (WHERE ${ACTIVE_CONDITION})`, 'active')
      .addSelect('COUNT(*)', 'total')
      .setParameter('active', RestaurantStatus.ACTIVE)
      .getRawOne<{ active: string; total: string }>();

    const active = Number(counts?.active ?? 0);
    return { active, inactive: Number(counts?.total ?? 0) - active };
  }

  // The newest live restaurants with their owner (dashboard).
  findLatest(limit: number): Promise<Restaurant[]> {
    return this.restaurantRepo.find({
      relations: { owner: true, config: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  /**
   * Live restaurants serving their menu (switched on, owner active: see
   * setOwnerActive), oldest first, at most `limit`. One aggregate query: the
   * date is the latest change to the restaurant, its config, its active categories or
   * their live dishes (soft-deleted joins are excluded by the query builder).
   */
  findServingMenuRefs(limit: number): Promise<ServingMenuRef[]> {
    return this.restaurantRepo
      .createQueryBuilder('restaurant')
      .select('restaurant.slug', 'slug')
      .addSelect('restaurant.coverImageUrl', 'coverImageUrl')
      .addSelect(
        'GREATEST(restaurant.updatedAt, MAX(config.updatedAt), MAX(category.updatedAt), MAX(dish.updatedAt))',
        'updatedAt',
      )
      .innerJoin('restaurant.config', 'config')
      .leftJoin('restaurant.categories', 'category', 'category.isActive = true')
      .leftJoin('category.dishes', 'dish', 'dish.isAvailable = true')
      .where(ACTIVE_CONDITION, { active: RestaurantStatus.ACTIVE })
      .groupBy('restaurant.id')
      .orderBy('restaurant.id', 'ASC')
      .limit(limit)
      .getRawMany<ServingMenuRef>();
  }

  /**
   * The restaurant a public menu link points at, or null when the slug is
   * unknown or the restaurant was deleted. It may be switched off (by root or
   * with its owner deactivated): the menu tells that case apart.
   */
  findLiveBySlug(slug: string): Promise<Restaurant | null> {
    return this.restaurantRepo.findOne({
      where: { slug },
      relations: { config: true },
    });
  }

  /**
   * 3D dishes of a restaurant: used = live dishes that consumed a slot (one
   * COUNT query; soft-deleted dishes are excluded by the query builder).
   */
  async getArQuota(restaurantId: number): Promise<ArQuota> {
    const config =
      await this.restaurantConfigsService.findByRestaurantId(restaurantId);

    const used = await this.dishRepo
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .where('category.restaurantId = :restaurantId', { restaurantId })
      .andWhere('dish.arSlotConsumedAt IS NOT NULL')
      .getCount();

    return {
      active: config.arDishesActive,
      limit: config.arDishesLimit,
      used,
      remaining: Math.max(config.arDishesLimit - used, 0),
    };
  }

  /**
   * Changes only the fields sent. The currency rule is checked against the
   * result (a new main currency with the stored list, or the other way round).
   */
  // `wifi` only comes from the owner's input (UpdateMyRestaurantInput); omitted, it stays as it is.
  async update(
    uuid: string,
    {
      wifi,
      ...args
    }: UpdateRestaurantInput & Pick<UpdateMyRestaurantInput, 'wifi'>,
  ): Promise<SuccessReponse> {
    assertNoNullFields(args, REQUIRED_FIELDS);
    const { restaurantFields, configFields } = splitRestaurantInput(args);
    this.assertImageUrlsAllowed(restaurantFields);
    const restaurant = await this.findByUuid(uuid);
    const { config } = restaurant;

    assertCurrencySupported(
      configFields.currency ?? config.currency,
      configFields.supportedCurrencies ?? config.supportedCurrencies,
    );

    const slug =
      restaurantFields.slug && restaurantFields.slug !== restaurant.slug
        ? await this.assertSlugAvailable(restaurantFields.slug, restaurant.id)
        : restaurant.slug;

    const wifiColumns = wifi === undefined ? {} : toWifiColumns(wifi);
    await runInTransaction(this.dataSource, async (manager) => {
      await manager.save(
        manager.merge(Restaurant, restaurant, restaurantFields, { slug }),
      );
      await manager.save(
        manager.merge(RestaurantConfig, config, configFields, wifiColumns),
      );
    });

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Soft delete of the restaurant and, in the same transaction, its owner:
   * the menu stops answering, the slug becomes free again, the owner's email
   * becomes free too and its open sessions stop working.
   */
  async remove(uuid: string): Promise<SuccessReponse> {
    const { id } = await this.findByUuid(uuid);
    await runInTransaction(this.dataSource, async (manager) => {
      await manager.softDelete(Restaurant, { id });
      await this.usersService.softDeleteOwnerOfRestaurant(id, manager);
    });
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  // A slug chosen by hand must be free (soft-deleted restaurants do not count).
  private async assertSlugAvailable(
    slug: string,
    exceptId?: number,
  ): Promise<string> {
    if (await this.isSlugTaken(slug, exceptId)) {
      throw new ConflictException(RESTAURANT_MESSAGES.SLUG_TAKEN);
    }
    return slug;
  }

  private isSlugTaken(slug: string, exceptId?: number): Promise<boolean> {
    return this.restaurantRepo.exists({
      where: exceptId === undefined ? { slug } : { slug, id: Not(exceptId) },
    });
  }
}
