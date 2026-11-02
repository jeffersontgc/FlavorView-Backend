import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import type { PaginationInput } from '../../common/dto/pagination.input.js';
import { runInTransaction } from '../../database/utils/run-in-transaction.js';
import { DishScanCleanup } from '../../dish-scans/dish-scan-cleanup.service.js';
import { CATEGORY_MESSAGES } from '../../utils/constants.js';
import { assertNoNullFields, nextSortOrder } from '../../utils/helpers.js';
import { formatResponse, getSkip } from '../../utils/pagination.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import { buildUniqueSlug } from '../../utils/utils.js';
import { Category } from '../categories.entity.js';
import type { CategoriesFilterInput } from '../dto/categories-filter.input.js';
import type { CreateCategoryInput } from '../dto/create-category.input.js';
import type { UpdateCategoryInput } from '../dto/update-category.input.js';
import type { PaginatedCategoryOverviews } from '../models/category-overview.model.js';
import type { PaginatedCategories } from '../models/paginated-categories.model.js';

// NOT NULL columns: an update may omit them, never send them as null.
const REQUIRED_FIELDS = [
  'name',
  'sortOrder',
  'isActive',
] as const satisfies readonly (keyof UpdateCategoryInput)[];

// Menu order; the name breaks ties so pages never shuffle.
const CATEGORY_ORDER = { sortOrder: 'ASC', name: 'ASC', id: 'ASC' } as const;

// Live dishes of the category being read: a correlated COUNT, so no query per row.
const DISHES_COUNT_SUBQUERY =
  '(SELECT COUNT(*) FROM dishes WHERE dishes.category_id = category.id AND dishes.deleted_at IS NULL)';

/**
 * Categories of one restaurant. Every method takes the restaurant it works on
 * (the owner's, from the session): a category of another restaurant is "not
 * found", so its existence is not revealed either.
 */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly dishScanCleanup: DishScanCleanup,
  ) {}

  async create(
    restaurantId: number,
    args: CreateCategoryInput,
  ): Promise<SuccessReponse> {
    const uuid = uuidv4();
    const slug = args.slug
      ? await this.assertSlugAvailable(restaurantId, args.slug)
      : await buildUniqueSlug(args.name, uuid, (candidate) =>
          this.isSlugTaken(restaurantId, candidate),
        );

    const category = this.categoryRepo.create({
      uuid,
      restaurantId,
      name: args.name,
      slug,
      description: args.description ?? null,
      icon: args.icon ?? null,
      sortOrder: args.sortOrder ?? (await this.getNextSortOrder(restaurantId)),
      isActive: args.isActive ?? true,
    });
    await this.categoryRepo.save(category);

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  // The owner's panel: every category of the restaurant, inactive ones too.
  async findPage(
    restaurantId: number,
    { page, take }: PaginationInput,
  ): Promise<PaginatedCategories> {
    const [items, total] = await this.categoryRepo.findAndCount({
      where: { restaurantId },
      order: CATEGORY_ORDER,
      skip: getSkip(take, page),
      take,
    });
    return { items, pageInfo: formatResponse(page, take, total) };
  }

  /**
   * Root console listing across restaurants, each category with its live dish
   * count. The inner join leaves out categories of deleted restaurants; both
   * joins are to-one, so offset/limit keeps the raw rows aligned with the
   * entities and the count is read by index.
   */
  async findOverviewPage(
    { restaurantUuid }: CategoriesFilterInput,
    { page, take }: PaginationInput,
  ): Promise<PaginatedCategoryOverviews> {
    const query = this.categoryRepo
      .createQueryBuilder('category')
      .innerJoinAndSelect('category.restaurant', 'restaurant');

    if (restaurantUuid) {
      query.andWhere('restaurant.uuid = :restaurantUuid', { restaurantUuid });
    }

    const total = await query.getCount();
    const { entities, raw } = await query
      .addSelect(DISHES_COUNT_SUBQUERY, 'dishes_count')
      .orderBy('restaurant.name', 'ASC')
      .addOrderBy('category.sortOrder', 'ASC')
      .addOrderBy('category.id', 'ASC')
      .offset(getSkip(take, page))
      .limit(take)
      .getRawAndEntities<{ dishes_count: string }>();

    const items = entities.map((category, index) => ({
      category,
      dishesCount: Number(raw[index].dishes_count),
    }));
    return { items, pageInfo: formatResponse(page, take, total) };
  }

  // Live categories of the restaurant, in one COUNT query.
  async countByRestaurant(
    restaurantId: number,
  ): Promise<{ total: number; active: number }> {
    const counts = await this.categoryRepo
      .createQueryBuilder('category')
      .select('COUNT(*)', 'total')
      .addSelect('COUNT(*) FILTER (WHERE category.isActive = true)', 'active')
      .where('category.restaurantId = :restaurantId', { restaurantId })
      .getRawOne<{ total: string; active: string }>();

    return {
      total: Number(counts?.total ?? 0),
      active: Number(counts?.active ?? 0),
    };
  }

  // The public menu: only active categories, in menu order.
  findActiveByRestaurant(restaurantId: number): Promise<Category[]> {
    return this.categoryRepo.find({
      where: { restaurantId, isActive: true },
      order: CATEGORY_ORDER,
    });
  }

  async findByUuid(restaurantId: number, uuid: string): Promise<Category> {
    const category = await this.categoryRepo.findOne({
      where: { uuid, restaurantId },
    });
    if (!category) throw new NotFoundException(CATEGORY_MESSAGES.NOT_FOUND);
    return category;
  }

  // Changes only the fields sent; the slug only when sent explicitly.
  async update(
    restaurantId: number,
    uuid: string,
    args: UpdateCategoryInput,
  ): Promise<SuccessReponse> {
    assertNoNullFields(args, REQUIRED_FIELDS);
    const category = await this.findByUuid(restaurantId, uuid);
    const slug =
      args.slug && args.slug !== category.slug
        ? await this.assertSlugAvailable(restaurantId, args.slug, category.id)
        : category.slug;

    await this.categoryRepo.save(
      this.categoryRepo.merge(category, args, { slug }),
    );

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Soft delete: the category leaves the menu and its slug becomes free again.
   * Its dishes stop counting against the 3D limit, and their scans in flight
   * are discarded in the same transaction (their files go after the commit).
   */
  async remove(restaurantId: number, uuid: string): Promise<SuccessReponse> {
    const category = await this.findByUuid(restaurantId, uuid);
    const discardedScanUuids = await runInTransaction(
      this.dataSource,
      async (manager) => {
        await manager.softDelete(Category, { id: category.id });
        return this.dishScanCleanup.discardActiveScans(manager, {
          categoryId: category.id,
        });
      },
    );
    await this.dishScanCleanup.deleteFilesOf(discardedScanUuids);
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  private async assertSlugAvailable(
    restaurantId: number,
    slug: string,
    exceptId?: number,
  ): Promise<string> {
    if (await this.isSlugTaken(restaurantId, slug, exceptId)) {
      throw new ConflictException(CATEGORY_MESSAGES.SLUG_TAKEN);
    }
    return slug;
  }

  // Slugs are unique per restaurant (soft-deleted categories do not count).
  private isSlugTaken(
    restaurantId: number,
    slug: string,
    exceptId?: number,
  ): Promise<boolean> {
    return this.categoryRepo.exists({
      where:
        exceptId === undefined
          ? { restaurantId, slug }
          : { restaurantId, slug, id: Not(exceptId) },
    });
  }

  // New categories go after the last one of the restaurant.
  private async getNextSortOrder(restaurantId: number): Promise<number> {
    return nextSortOrder(
      await this.categoryRepo.maximum('sortOrder', { restaurantId }),
    );
  }
}
