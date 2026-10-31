import { NotFoundException, ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import type { AuthUser } from '../../types/auth.js';
import { RESTAURANT_MESSAGES } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
import { UpdateMyRestaurantInput } from '../dto/update-my-restaurant.input.js';
import { UpdateRestaurantInput } from '../dto/update-restaurant.input.js';
import { Restaurant } from '../restaurants.entity.js';
import { RestaurantService } from '../services/restaurant.service.js';

const UUID_VERSION = '4';

/**
 * Root manages every restaurant by uuid (global console). An owner only
 * reaches their own one through the `my*` operations, which take no uuid: the
 * restaurant comes from the session, so another one cannot be targeted.
 */
@Resolver(() => Restaurant)
export class RestaurantResolver {
  constructor(private readonly restaurantService: RestaurantService) {}

  @Roles(Role.ROOT)
  @Query(() => Restaurant)
  restaurant(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<Restaurant> {
    return this.restaurantService.findByUuid(uuid);
  }

  @Roles(Role.OWNER)
  @Query(() => Restaurant)
  myRestaurant(@CurrentUser() user: AuthUser): Promise<Restaurant> {
    return this.restaurantService.findByUuid(this.getOwnRestaurantUuid(user));
  }

  // The owner account (`args.owner`, required) is created in the same transaction.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  createRestaurant(@Args('args') args: CreateRestaurantInput): Promise<SuccessReponse> {
    return this.restaurantService.create(args);
  }

  // Deactivates an owner (uuid of the user): it can no longer sign in and its
  // restaurant becomes inactive.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  deactivateOwner(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.setOwnerActive(uuid, false);
  }

  // Reactivates an owner and its restaurant.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  activateOwner(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.setOwnerActive(uuid, true);
  }

  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  updateRestaurant(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
    @Args('args') args: UpdateRestaurantInput,
  ): Promise<SuccessReponse> {
    return this.restaurantService.update(uuid, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  updateMyRestaurant(
    @CurrentUser() user: AuthUser,
    @Args('args') args: UpdateMyRestaurantInput,
  ): Promise<SuccessReponse> {
    return this.restaurantService.update(this.getOwnRestaurantUuid(user), args);
  }

  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  removeRestaurant(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.remove(uuid);
  }

  // An owner session always has one (AuthService refuses owners without it).
  private getOwnRestaurantUuid(user: AuthUser): string {
    if (!user.restaurantUuid) throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
    return user.restaurantUuid;
  }
}
