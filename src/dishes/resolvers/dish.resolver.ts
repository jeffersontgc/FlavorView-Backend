import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantId } from '../../auth/utils/owner-scope.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import type { AuthUser } from '../../types/auth.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { CreateDishInput } from '../dto/create-dish.input.js';
import { DishesFilterInput } from '../dto/dishes-filter.input.js';
import { UpdateDishInput } from '../dto/update-dish.input.js';
import { Dish } from '../entity/dishes.entity.js';
import { PaginatedDishes } from '../models/paginated-dishes.model.js';
import { DishesService } from '../services/dishes.service.js';

/**
 * The owner manages the dishes of their own restaurant: the restaurant always
 * comes from the session, never from the request.
 */
@Resolver(() => Dish)
export class DishesResolver {
  constructor(private readonly dishesService: DishesService) {}

  // Whether the dish already counts against the restaurant's 3D dishes limit.
  @ResolveField(() => Boolean)
  arSlotConsumed(@Parent() dish: Dish): boolean {
    return Boolean(dish.arSlotConsumedAt);
  }

  // Dishes of the restaurant (optionally of one category), with their category.
  @Roles(Role.OWNER)
  @Query(() => PaginatedDishes)
  myDishes(
    @CurrentUser() user: AuthUser,
    @Args('filter', { type: () => DishesFilterInput, nullable: true })
    filter: DishesFilterInput = new DishesFilterInput(),
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput = new PaginationInput(),
  ): Promise<PaginatedDishes> {
    return this.dishesService.findPage(getOwnRestaurantId(user), filter, pagination);
  }

  // One dish with its category, options and items.
  @Roles(Role.OWNER)
  @Query(() => Dish)
  myDish(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<Dish> {
    return this.dishesService.findDetail(getOwnRestaurantId(user), uuid);
  }

  // `args.options` (with their items) are created in the same transaction.
  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  createDish(
    @CurrentUser() user: AuthUser,
    @Args('args') args: CreateDishInput,
  ): Promise<SuccessReponse> {
    return this.dishesService.create(getOwnRestaurantId(user), args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  updateDish(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
    @Args('args') args: UpdateDishInput,
  ): Promise<SuccessReponse> {
    return this.dishesService.update(getOwnRestaurantId(user), uuid, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  removeDish(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.dishesService.remove(getOwnRestaurantId(user), uuid);
  }
}
