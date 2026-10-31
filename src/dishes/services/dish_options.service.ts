import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { runInTransaction } from '../../database/utils/run-in-transaction.js';
import { DISH_OPTION_MESSAGES } from '../../utils/constants.js';
import { assertNoNullFields, nextSortOrder } from '../../utils/helpers.js';
import { RESPONSE_STATUS } from '../../utils/status.js';
import type { SuccessReponse } from '../../utils/success.js';
import type { CreateDishOptionInput } from '../dto/create-dish-option.input.js';
import type { UpdateDishOptionInput } from '../dto/update-dish-option.input.js';
import { DishOption } from '../entity/dish_options.entity.js';
import {
  assertSelectionRules,
  buildSelectionRules,
  mergeSelectionRules,
} from '../utils/selection-rules.js';
import { DishOptionItemsService } from './dish_option_items.service.js';

const REQUIRED_FIELDS = [
  'name',
  'isRequired',
  'minSelections',
  'maxSelections',
  'sortOrder',
] as const satisfies readonly (keyof UpdateDishOptionInput)[];

/**
 * Options (groups of choices) of a dish. Methods that receive a uuid are
 * scoped to a restaurant: an option of another restaurant is "not found".
 */
@Injectable()
export class DishOptionsService {
  constructor(
    @InjectRepository(DishOption)
    private readonly optionRepo: Repository<DishOption>,
    private readonly dataSource: DataSource,
    private readonly itemsService: DishOptionItemsService,
  ) {}

  /**
   * Creates an option of a dish the caller already resolved, with its items,
   * on the caller's transaction. `defaultSortOrder` is its position in the
   * nested list it came in (createDish).
   */
  async createForDish(
    dishId: number,
    args: CreateDishOptionInput,
    manager: EntityManager,
    defaultSortOrder?: number,
  ): Promise<DishOption> {
    const rules = buildSelectionRules(args);
    assertSelectionRules(rules);
    const optionRepo = manager.getRepository(DishOption);
    const sortOrder =
      args.sortOrder ?? defaultSortOrder ?? nextSortOrder(await optionRepo.maximum('sortOrder', { dishId }));

    const option = await optionRepo.save(
      optionRepo.create({ uuid: uuidv4(), dishId, name: args.name, sortOrder, ...rules }),
    );
    for (const [index, item] of (args.items ?? []).entries()) {
      await this.itemsService.createForOption(option.id, item, manager, index);
    }
    return option;
  }

  // An option (and its items) for an existing dish, in one transaction.
  async create(dishId: number, args: CreateDishOptionInput): Promise<SuccessReponse> {
    const option = await runInTransaction(this.dataSource, (manager) =>
      this.createForDish(dishId, args, manager),
    );
    return { status: RESPONSE_STATUS.OK, uuid: option.uuid };
  }

  async findByUuid(restaurantId: number, uuid: string): Promise<DishOption> {
    const option = await this.optionRepo.findOne({
      where: { uuid, dish: { category: { restaurantId } } },
    });
    if (!option) throw new NotFoundException(DISH_OPTION_MESSAGES.NOT_FOUND);
    return option;
  }

  // The selection rules are checked on the result (stored values + changes).
  async update(restaurantId: number, uuid: string, args: UpdateDishOptionInput): Promise<SuccessReponse> {
    assertNoNullFields(args, REQUIRED_FIELDS);
    const option = await this.findByUuid(restaurantId, uuid);
    const rules = mergeSelectionRules(option, args);
    assertSelectionRules(rules);

    await this.optionRepo.save(this.optionRepo.merge(option, args, rules));
    return { status: RESPONSE_STATUS.OK, uuid };
  }

  // Deletes the option; its items go with it (ON DELETE CASCADE).
  async remove(restaurantId: number, uuid: string): Promise<SuccessReponse> {
    const option = await this.findByUuid(restaurantId, uuid);
    await this.optionRepo.delete({ id: option.id });
    return { status: RESPONSE_STATUS.OK, uuid };
  }
}
