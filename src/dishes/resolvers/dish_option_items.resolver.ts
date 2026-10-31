import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantId } from '../../auth/utils/owner-scope.js';
import type { AuthUser } from '../../types/auth.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { CreateDishOptionItemInput } from '../dto/create-dish-option-item.input.js';
import { UpdateDishOptionItemInput } from '../dto/update-dish-option-item.input.js';
import { DishOptionItem } from '../entity/dish_option_items.entity.js';
import { DishOptionItemsService } from '../services/dish_option_items.service.js';
import { DishOptionsService } from '../services/dish_options.service.js';

// Items (choices) of the options of the owner's dishes.
@Resolver(() => DishOptionItem)
export class DishOptionItemsResolver {
  constructor(
    private readonly optionsService: DishOptionsService,
    private readonly itemsService: DishOptionItemsService,
  ) {}

  // An item for an option of a dish of the owner's restaurant.
  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  async createDishOptionItem(
    @CurrentUser() user: AuthUser,
    @Args('optionUuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    optionUuid: string,
    @Args('args') args: CreateDishOptionItemInput,
  ): Promise<SuccessReponse> {
    const option = await this.optionsService.findByUuid(getOwnRestaurantId(user), optionUuid);
    return this.itemsService.create(option.id, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  updateDishOptionItem(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
    @Args('args') args: UpdateDishOptionItemInput,
  ): Promise<SuccessReponse> {
    return this.itemsService.update(getOwnRestaurantId(user), uuid, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  removeDishOptionItem(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.itemsService.remove(getOwnRestaurantId(user), uuid);
  }
}
