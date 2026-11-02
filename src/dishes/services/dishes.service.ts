import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Not, Repository } from 'typeorm';
import { DishScanCleanup } from '../../dish-scans/dish-scan-cleanup.service.js';
import { DishScan } from '../../dish-scans/dish-scans.entity.js';
import { DishScanStatus } from '../../utils/enums/dish-scans.js';
import { v4 as uuidv4 } from 'uuid';
import type { Category } from '../../categories/categories.entity.js';
import { CategoriesService } from '../../categories/services/categories.service.js';
import type { PaginationInput } from '../../common/dto/pagination.input.js';
import { runInTransaction } from '../../database/utils/run-in-transaction.js';
import { DISH_MESSAGES } from '../../utils/constants.js';
import { assertNoNullFields, nextSortOrder } from '../../utils/helpers.js';
import { formatResponse, getSkip } from '../../utils/pagination.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import { buildUniqueSlug } from '../../utils/utils.js';
import { FileStorage } from '../../storage/file-storage.js';
import type { CreateDishInput } from '../dto/create-dish.input.js';
import type { DishesFilterInput } from '../dto/dishes-filter.input.js';
import type { UpdateDishInput } from '../dto/update-dish.input.js';
import { Dish } from '../entity/dishes.entity.js';
import type { PaginatedDishes } from '../models/paginated-dishes.model.js';
import {
  EMPTY_DISH_PHOTOS,
  listNewPhotoUrls,
  readDishPhotos,
  resolveDishPhotos,
  type DishPhotos,
} from '../utils/dish-photos.js';
import { DishOptionsService } from './dish_options.service.js';

export interface DishMenuCounts {
  total: number;
  available: number;
  withModel: number;
  withoutImage: number;
}

const REQUIRED_FIELDS = [
  'categoryUuid',
  'name',
  'price',
  'isAvailable',
  'sortOrder',
  'imageUrls',
] as const satisfies readonly (keyof UpdateDishInput)[];

// Menu order; name and id break ties so pages never shuffle.
const DISH_ORDER = { sortOrder: 'ASC', name: 'ASC', id: 'ASC' } as const;

// A dish with its options and their items, each list in menu order.
const DETAIL_ORDER = {
  options: {
    sortOrder: 'ASC',
    id: 'ASC',
    items: { sortOrder: 'ASC', id: 'ASC' },
  },
} as const;

/**
 * Dishes of one restaurant. Every method that receives a uuid takes the
 * restaurant it works on (the owner's, from the session): a dish of another
 * restaurant is "not found".
 */
const HTTPS_PREFIX = 'https://';

@Injectable()
export class DishesService {
  constructor(
    @InjectRepository(Dish)
    private readonly dishRepo: Repository<Dish>,
    private readonly dataSource: DataSource,
    private readonly categoriesService: CategoriesService,
    private readonly optionsService: DishOptionsService,
    private readonly storage: FileStorage,
    private readonly dishScanCleanup: DishScanCleanup,
  ) {}

  // A model URL is https, or one of our own stored files (http on localhost in development)
  private assertModelUrlsAllowed(
    urls: readonly (string | null | undefined)[],
  ): void {
    const isAllowed = (url: string) =>
      url.startsWith(HTTPS_PREFIX) || this.storage.isPublicUrl(url);
    if (urls.some((url) => url && !isAllowed(url))) {
      throw new BadRequestException(DISH_MESSAGES.MODEL_URL_NOT_ALLOWED);
    }
  }

  /**
   * The gallery after this change (see resolveDishPhotos for the rules). Only
   * the photos not stored yet must be https or our own stored files.
   */
  private resolvePhotos(
    current: DishPhotos,
    args: Pick<CreateDishInput, 'imageUrl' | 'imageUrls'>,
  ): DishPhotos {
    const photos = resolveDishPhotos(current, args);
    const isAllowed = (url: string) =>
      url.startsWith(HTTPS_PREFIX) || this.storage.isPublicUrl(url);
    if (listNewPhotoUrls(current, photos).some((url) => !isAllowed(url))) {
      throw new BadRequestException(DISH_MESSAGES.PHOTO_URL_NOT_ALLOWED);
    }
    return photos;
  }

  /**
   * Creates the dish in a category of the restaurant together with its
   * options and items, in one transaction: an invalid option leaves no dish.
   */
  async create(
    restaurantId: number,
    args: CreateDishInput,
  ): Promise<SuccessReponse> {
    this.assertModelUrlsAllowed([args.modelGlbUrl, args.modelUsdzUrl]);
    const photos = this.resolvePhotos(EMPTY_DISH_PHOTOS, args);
    const category = await this.categoriesService.findByUuid(
      restaurantId,
      args.categoryUuid,
    );
    const uuid = uuidv4();
    const slug = args.slug
      ? await this.assertSlugAvailable(category.id, args.slug)
      : await buildUniqueSlug(args.name, uuid, (candidate) =>
          this.isSlugTaken(category.id, candidate),
        );
    const sortOrder =
      args.sortOrder ??
      nextSortOrder(
        await this.dishRepo.maximum('sortOrder', { categoryId: category.id }),
      );

    await runInTransaction(this.dataSource, async (manager) => {
      const dish = await manager.save(
        manager.create(Dish, {
          uuid,
          categoryId: category.id,
          name: args.name,
          slug,
          description: args.description ?? null,
          price: args.price,
          imageUrl: photos.imageUrl,
          imageUrls: photos.imageUrls,
          modelGlbUrl: args.modelGlbUrl ?? null,
          modelUsdzUrl: args.modelUsdzUrl ?? null,
          isAvailable: args.isAvailable ?? true,
          sortOrder,
        }),
      );
      for (const [index, option] of (args.options ?? []).entries()) {
        await this.optionsService.createForDish(
          dish.id,
          option,
          manager,
          index,
        );
      }
    });

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * The owner's panel: dishes of the restaurant (or of one of its categories),
   * with their options (not their items) so a dish card can count them
   * without a query per dish.
   */
  async findPage(
    restaurantId: number,
    filter: DishesFilterInput,
    { page, take }: PaginationInput,
  ): Promise<PaginatedDishes> {
    const [items, total] = await this.dishRepo.findAndCount({
      where: {
        category: {
          restaurantId,
          ...(filter.categoryUuid && { uuid: filter.categoryUuid }),
        },
      },
      relations: { category: true, options: true },
      order: DISH_ORDER,
      skip: getSkip(take, page),
      take,
    });
    return { items, pageInfo: formatResponse(page, take, total) };
  }

  // A dish of the restaurant with its category (no options).
  async findByUuid(restaurantId: number, uuid: string): Promise<Dish> {
    const dish = await this.dishRepo.findOne({
      where: { uuid, category: { restaurantId } },
      relations: { category: true },
    });
    if (!dish) throw new NotFoundException(DISH_MESSAGES.NOT_FOUND);
    return dish;
  }

  // A dish of the restaurant with its category, options and items, in order.
  async findDetail(restaurantId: number, uuid: string): Promise<Dish> {
    const dish = await this.dishRepo.findOne({
      where: { uuid, category: { restaurantId } },
      relations: { category: true, options: { items: true } },
      order: DETAIL_ORDER,
    });
    if (!dish) throw new NotFoundException(DISH_MESSAGES.NOT_FOUND);
    return dish;
  }

  /**
   * Changes only the fields sent. `categoryUuid` moves the dish to another
   * category of the same restaurant; its slug must be free there too. With
   * `expectedUpdatedAt` (the version the form was rendered from), a dish
   * changed since then is refused instead of overwritten.
   */
  async update(
    restaurantId: number,
    uuid: string,
    input: UpdateDishInput,
  ): Promise<SuccessReponse> {
    const { expectedUpdatedAt, ...args } = input;
    assertNoNullFields(args, REQUIRED_FIELDS);
    const dish = await this.findByUuid(restaurantId, uuid);
    this.assertNotChangedSince(dish.updatedAt, expectedUpdatedAt);
    // Only a changed URL is checked: re-saving a dish keeps the model it already has
    this.assertModelUrlsAllowed([
      args.modelGlbUrl !== dish.modelGlbUrl ? args.modelGlbUrl : undefined,
      args.modelUsdzUrl !== dish.modelUsdzUrl ? args.modelUsdzUrl : undefined,
    ]);
    const photos = this.resolvePhotos(readDishPhotos(dish), args);
    const category = await this.resolveTargetCategory(
      restaurantId,
      dish,
      args.categoryUuid,
    );
    const slug = args.slug ?? dish.slug;
    if (slug !== dish.slug || category.id !== dish.categoryId) {
      await this.assertSlugAvailable(category.id, slug, dish.id);
    }

    const hadModel = dish.modelGlbUrl !== null || dish.modelUsdzUrl !== null;
    const merged = this.dishRepo.merge(dish, args, {
      ...photos,
      slug,
      categoryId: category.id,
      category,
    });
    const hasModel =
      merged.modelGlbUrl !== null || merged.modelUsdzUrl !== null;

    await runInTransaction(this.dataSource, async (manager) => {
      // Re-read under a row lock: a write that landed after findByUuid is caught too
      if (expectedUpdatedAt) {
        const locked = await manager.findOne(Dish, {
          select: { id: true, updatedAt: true },
          where: { id: dish.id },
          lock: { mode: 'pessimistic_write' },
        });
        if (!locked) throw new NotFoundException(DISH_MESSAGES.NOT_FOUND);
        this.assertNotChangedSince(locked.updatedAt, expectedUpdatedAt);
      }
      await manager.save(merged);
      if (hadModel && !hasModel)
        await this.releaseSlotOfRemovedModel(manager, merged);
    });
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  private assertNotChangedSince(
    storedUpdatedAt: Date,
    expectedUpdatedAt: Date | undefined,
  ): void {
    if (
      expectedUpdatedAt &&
      storedUpdatedAt.getTime() > expectedUpdatedAt.getTime()
    ) {
      throw new ConflictException(DISH_MESSAGES.CHANGED_SINCE_READ);
    }
  }

  /**
   * The dish lost its model: a scan applied to it goes back to `ready` and its
   * 3D slot is freed. A scan still in flight keeps the slot: the dish is about
   * to get a model again.
   */
  private async releaseSlotOfRemovedModel(
    manager: EntityManager,
    dish: Dish,
  ): Promise<void> {
    await manager.update(
      DishScan,
      { dishId: dish.id, status: DishScanStatus.APPLIED },
      { status: DishScanStatus.READY },
    );
    const hasScanInFlight = await manager.exists(DishScan, {
      where: {
        dishId: dish.id,
        status: In([
          DishScanStatus.QUEUED,
          DishScanStatus.PROCESSING,
          DishScanStatus.OPTIMIZING,
        ]),
      },
    });
    if (!hasScanInFlight)
      await manager.update(Dish, { id: dish.id }, { arSlotConsumedAt: null });
  }

  /**
   * Soft delete: the dish leaves the menu, its slug becomes free again and its
   * 3D slot stops counting. Its scans in flight are discarded in the same
   * transaction; their files go after the commit.
   */
  async remove(restaurantId: number, uuid: string): Promise<SuccessReponse> {
    const dish = await this.findByUuid(restaurantId, uuid);
    const discardedScanUuids = await runInTransaction(
      this.dataSource,
      async (manager) => {
        await manager.softDelete(Dish, { id: dish.id });
        return this.dishScanCleanup.discardActiveScans(manager, {
          dishId: dish.id,
        });
      },
    );
    await this.dishScanCleanup.deleteFilesOf(discardedScanUuids);
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Every dish of these categories with options and items, in menu order, in
   * one query (no query per dish). Unavailable dishes are left out: they do
   * not show on the public menu.
   */
  findForMenu(categoryIds: number[]): Promise<Dish[]> {
    if (categoryIds.length === 0) return Promise.resolve([]);
    return this.dishRepo.find({
      where: { categoryId: In(categoryIds), isAvailable: true },
      relations: { options: { items: true } },
      order: { ...DISH_ORDER, ...DETAIL_ORDER },
    });
  }

  // A dish the public menu shows: available, in a live active category of the restaurant. Null otherwise.
  findVisibleByUuid(restaurantId: number, uuid: string): Promise<Dish | null> {
    return this.dishRepo
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .where('dish.uuid = :uuid', { uuid })
      .andWhere('category.restaurantId = :restaurantId', { restaurantId })
      .andWhere('category.isActive = true')
      .andWhere('dish.isAvailable = true')
      .getOne();
  }

  // Live dishes of live categories of the restaurant, in one COUNT query.
  async countByRestaurant(
    restaurantId: number,
  ): Promise<{ total: number; available: number }> {
    const counts = await this.dishRepo
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(*) FILTER (WHERE dish.isAvailable = true)', 'available')
      .where('category.restaurantId = :restaurantId', { restaurantId })
      .getRawOne<{ total: string; available: string }>();

    return {
      total: Number(counts?.total ?? 0),
      available: Number(counts?.available ?? 0),
    };
  }

  /**
   * Figures of the restaurant's live dishes (of live categories), in one
   * COUNT query. A dish "has a model" with a .glb or .usdz url, and "has no
   * image" with a null or blank image url.
   */
  async getMenuCounts(restaurantId: number): Promise<DishMenuCounts> {
    const counts = await this.dishRepo
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(*) FILTER (WHERE dish.isAvailable = true)', 'available')
      .addSelect(
        'COUNT(*) FILTER (WHERE dish.modelGlbUrl IS NOT NULL OR dish.modelUsdzUrl IS NOT NULL)',
        'withModel',
      )
      .addSelect(
        "COUNT(*) FILTER (WHERE dish.imageUrl IS NULL OR TRIM(dish.imageUrl) = '')",
        'withoutImage',
      )
      .where('category.restaurantId = :restaurantId', { restaurantId })
      .getRawOne<
        Record<'total' | 'available' | 'withModel' | 'withoutImage', string>
      >();

    return {
      total: Number(counts?.total ?? 0),
      available: Number(counts?.available ?? 0),
      withModel: Number(counts?.withModel ?? 0),
      withoutImage: Number(counts?.withoutImage ?? 0),
    };
  }

  // The dishes of the restaurant edited last (live ones, of live categories).
  findRecent(restaurantId: number, limit: number): Promise<Dish[]> {
    return this.dishRepo.find({
      where: { category: { restaurantId } },
      relations: { category: true },
      order: { updatedAt: 'DESC', id: 'DESC' },
      take: limit,
    });
  }

  // Live dishes of live categories of live restaurants (the joins add the deleted_at filters).
  countAll(): Promise<number> {
    return this.dishRepo
      .createQueryBuilder('dish')
      .innerJoin('dish.category', 'category')
      .innerJoin('category.restaurant', 'restaurant')
      .getCount();
  }

  // The dish's current category, or the one it moves to (same restaurant only).
  private async resolveTargetCategory(
    restaurantId: number,
    dish: Dish,
    categoryUuid: string | undefined,
  ): Promise<Category> {
    if (categoryUuid && categoryUuid !== dish.category?.uuid) {
      return this.categoriesService.findByUuid(restaurantId, categoryUuid);
    }
    // findByUuid loads it; a dish whose category is gone cannot be edited.
    if (!dish.category) throw new NotFoundException(DISH_MESSAGES.NOT_FOUND);
    return dish.category;
  }

  private async assertSlugAvailable(
    categoryId: number,
    slug: string,
    exceptId?: number,
  ): Promise<string> {
    if (await this.isSlugTaken(categoryId, slug, exceptId)) {
      throw new ConflictException(DISH_MESSAGES.SLUG_TAKEN);
    }
    return slug;
  }

  // Slugs are unique per category (soft-deleted dishes do not count).
  private isSlugTaken(
    categoryId: number,
    slug: string,
    exceptId?: number,
  ): Promise<boolean> {
    return this.dishRepo.exists({
      where:
        exceptId === undefined
          ? { categoryId, slug }
          : { categoryId, slug, id: Not(exceptId) },
    });
  }
}
