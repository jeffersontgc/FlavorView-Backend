import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { DISH_OPTION_ITEM_MESSAGES } from '../../utils/constants.js';
import { assertNoNullFields, nextSortOrder } from '../../utils/helpers.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import type { CreateDishOptionItemInput } from '../dto/create-dish-option-item.input.js';
import type { UpdateDishOptionItemInput } from '../dto/update-dish-option-item.input.js';
import { DishOptionItem } from '../entity/dish_option_items.entity.js';

const REQUIRED_FIELDS = [
  'name',
  'additionalPrice',
  'sortOrder',
] as const satisfies readonly (keyof UpdateDishOptionItemInput)[];

/**
 * Items (choices) of a dish option. Methods that receive a uuid are scoped to
 * a restaurant: an item of another restaurant is "not found".
 */
@Injectable()
export class DishOptionItemsService {
  constructor(
    @InjectRepository(DishOptionItem)
    private readonly itemRepo: Repository<DishOptionItem>,
  ) {}

  /**
   * Creates an item of an option the caller already resolved. Runs on the
   * caller's transaction when a manager is given (nested creation of a dish
   * or an option). `defaultSortOrder` is its position in that nested list.
   */
  async createForOption(
    dishOptionId: number,
    args: CreateDishOptionItemInput,
    manager: EntityManager = this.itemRepo.manager,
    defaultSortOrder?: number,
  ): Promise<DishOptionItem> {
    const itemRepo = manager.getRepository(DishOptionItem);
    const sortOrder =
      args.sortOrder ??
      defaultSortOrder ??
      nextSortOrder(await itemRepo.maximum('sortOrder', { dishOptionId }));

    return itemRepo.save(
      itemRepo.create({
        uuid: uuidv4(),
        dishOptionId,
        name: args.name,
        additionalPrice: args.additionalPrice ?? 0,
        sortOrder,
      }),
    );
  }

  async create(dishOptionId: number, args: CreateDishOptionItemInput): Promise<SuccessReponse> {
    const item = await this.createForOption(dishOptionId, args);
    return { status: RESPONSE_STATUS.OK, uuid: item.uuid };
  }

  async findByUuid(restaurantId: number, uuid: string): Promise<DishOptionItem> {
    const item = await this.itemRepo.findOne({
      where: { uuid, dishOption: { dish: { category: { restaurantId } } } },
    });
    if (!item) throw new NotFoundException(DISH_OPTION_ITEM_MESSAGES.NOT_FOUND);
    return item;
  }

  async update(restaurantId: number, uuid: string, args: UpdateDishOptionItemInput): Promise<SuccessReponse> {
    assertNoNullFields(args, REQUIRED_FIELDS);
    const item = await this.findByUuid(restaurantId, uuid);
    await this.itemRepo.save(this.itemRepo.merge(item, args));
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  async remove(restaurantId: number, uuid: string): Promise<SuccessReponse> {
    const item = await this.findByUuid(restaurantId, uuid);
    await this.itemRepo.delete({ id: item.id });
    return { status: RESPONSE_STATUS.OK, uuid };
  }
}
