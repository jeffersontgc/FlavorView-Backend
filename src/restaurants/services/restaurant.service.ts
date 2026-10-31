import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Not, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { UsersService } from '../../users/services/users.service.js';
import {
  COLUMN_LENGTH,
  RESTAURANT_MESSAGES,
  SLUG_SUFFIX_LENGTH,
} from '../../utils/constants.js';
import { type Currency, RestaurantStatus } from '../../utils/enums/restaurants.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import { createSlug } from '../../utils/utils.js';
import type { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
import type { UpdateRestaurantInput } from '../dto/update-restaurant.input.js';
import { Restaurant } from '../restaurants.entity.js';

// Columns that are NOT NULL: an update may omit them, never send them as null.
const REQUIRED_FIELDS = [
  'name',
  'currency',
  'supportedCurrencies',
  'exchangeRate',
  'isActive',
] as const satisfies readonly (keyof UpdateRestaurantInput)[];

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
    private readonly dataSource: DataSource,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Creates the restaurant together with its owner account, in one
   * transaction: both are created or neither (e.g. a taken email leaves no
   * restaurant behind), so a restaurant never exists without an owner.
   */
  async create(args: CreateRestaurantInput): Promise<SuccessReponse> {
    const { owner, ...restaurantData } = args;
    assertCurrencySupported(restaurantData.currency, restaurantData.supportedCurrencies);

    const uuid = uuidv4();
    const slug = restaurantData.slug
      ? await this.assertSlugAvailable(restaurantData.slug)
      : await this.generateSlug(restaurantData.name, uuid);

    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const restaurant = queryRunner.manager.create(Restaurant, {
        ...restaurantData,
        uuid,
        slug,
      });
      await queryRunner.manager.save(restaurant);

      await this.usersService.createOwner(owner, restaurant, queryRunner.manager);

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Deactivates (or reactivates) a restaurant's owner and, in the same
   * transaction, its restaurant: a restaurant has exactly one owner, so it is
   * inactive exactly while that owner is. Returns the owner's uuid.
   */
  async setOwnerActive(ownerUuid: string, isActive: boolean): Promise<SuccessReponse> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const owner = await this.usersService.setOwnerActive(ownerUuid, isActive, queryRunner.manager);
      if (owner.restaurantId !== null) {
        await queryRunner.manager.update(
          Restaurant,
          { id: owner.restaurantId },
          { status: isActive ? RestaurantStatus.ACTIVE : RestaurantStatus.INACTIVE },
        );
      }

      await queryRunner.commitTransaction();
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }

    return { status: RESPONSE_STATUS.OK, uuid: ownerUuid };
  }

  async findByUuid(uuid: string): Promise<Restaurant> {
    const restaurant = await this.restaurantRepo.findOne({
      where: { uuid },
      relations: { owner: true },
    });
    if (!restaurant) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
    return restaurant;
  }

  /**
   * Changes only the fields sent. The currency rule is checked against the
   * result (a new main currency with the stored list, or the other way round).
   */
  async update(
    uuid: string,
    args: UpdateRestaurantInput,
  ): Promise<SuccessReponse> {
    const nullFields = REQUIRED_FIELDS.filter((field) => args[field] === null);
    if (nullFields.length > 0) {
      throw new BadRequestException(`${nullFields.join(', ')} cannot be null`);
    }
    const restaurant = await this.findByUuid(uuid);

    assertCurrencySupported(
      args.currency ?? restaurant.currency,
      args.supportedCurrencies ?? restaurant.supportedCurrencies,
    );

    const slug =
      args.slug && args.slug !== restaurant.slug
        ? await this.assertSlugAvailable(args.slug, restaurant.id)
        : restaurant.slug;

    await this.restaurantRepo.save(
      this.restaurantRepo.merge(restaurant, { ...args, slug }),
    );

    return { status: RESPONSE_STATUS.OK, uuid };
  }

  /**
   * Soft delete: the menu stops answering, its owners can no longer sign in
   * (AuthService checks the restaurant) and the slug becomes free again.
   */
  async remove(uuid: string): Promise<SuccessReponse> {
    const restaurant = await this.findByUuid(uuid);
    await this.restaurantRepo.softDelete({ id: restaurant.id });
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

  // From the name; when taken, a piece of the new uuid makes it unique.
  private async generateSlug(name: string, uuid: string): Promise<string> {
    const suffix = uuid.slice(0, SLUG_SUFFIX_LENGTH);
    const slug = createSlug(name) || suffix;
    if (!(await this.isSlugTaken(slug))) return slug;
    const maxBaseLength = COLUMN_LENGTH.SLUG - SLUG_SUFFIX_LENGTH - 1;
    return `${slug.slice(0, maxBaseLength).replace(/-+$/, '')}-${suffix}`;
  }

  private isSlugTaken(slug: string, exceptId?: number): Promise<boolean> {
    return this.restaurantRepo.exists({
      where: exceptId === undefined ? { slug } : { slug, id: Not(exceptId) },
    });
  }
}
