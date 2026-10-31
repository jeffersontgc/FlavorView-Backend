import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantId } from '../../auth/utils/owner-scope.js';
import type { AuthUser } from '../../types/auth.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { CreateDishOptionInput } from '../dto/create-dish-option.input.js';
import { UpdateDishOptionInput } from '../dto/update-dish-option.input.js';
import { DishOption } from '../entity/dish_options.entity.js';
import { DishOptionsService } from '../services/dish_options.service.js';
import { DishesService } from '../services/dishes.service.js';

// Options (groups of choices) of the owner's dishes.
@Resolver(() => DishOption)
export class DishOptionsResolver {
  constructor(
    private readonly dishesService: DishesService,
    private readonly optionsService: DishOptionsService,
  ) {}

  // An option (with its `items`) for a dish of the owner's restaurant.
  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  async createDishOption(
    @CurrentUser() user: AuthUser,
    @Args('dishUuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    dishUuid: string,
    @Args('args') args: CreateDishOptionInput,
  ): Promise<SuccessReponse> {
    const dish = await this.dishesService.findByUuid(getOwnRestaurantId(user), dishUuid);
    return this.optionsService.create(dish.id, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  updateDishOption(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
    @Args('args') args: UpdateDishOptionInput,
  ): Promise<SuccessReponse> {
    return this.optionsService.update(getOwnRestaurantId(user), uuid, args);
  }

  // Deletes the option together with its items.
  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  removeDishOption(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.optionsService.remove(getOwnRestaurantId(user), uuid);
  }
}
