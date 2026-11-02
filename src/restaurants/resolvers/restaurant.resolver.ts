import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import type { AuthUser } from '../../types/auth.js';
import {
  getOwnRestaurantId,
  getOwnRestaurantUuid,
} from '../../auth/utils/owner-scope.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { RestaurantConfig } from '../../restaurant-configs/restaurant-configs.entity.js';
import { RestaurantConfigsService } from '../../restaurant-configs/services/restaurant-configs.service.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { CreateRestaurantInput } from '../dto/create-restaurant.input.js';
import { RestaurantsFilterInput } from '../dto/restaurants-filter.input.js';
import { UpdateMyRestaurantInput } from '../dto/update-my-restaurant.input.js';
import { UpdateRestaurantInput } from '../dto/update-restaurant.input.js';
import { ArQuota } from '../models/ar-quota.model.js';
import { OwnerRestaurant } from '../models/owner-restaurant.model.js';
import { PaginatedRestaurants } from '../models/paginated-restaurants.model.js';
import { Restaurant } from '../restaurants.entity.js';
import { RestaurantService } from '../services/restaurant.service.js';

/**
 * Root manages every restaurant by uuid (global console). An owner only
 * reaches their own one through the `my*` operations, which take no uuid: the
 * restaurant comes from the session, so another one cannot be targeted.
 */
@Resolver(() => Restaurant)
export class RestaurantResolver {
  constructor(
    private readonly restaurantService: RestaurantService,
    private readonly restaurantConfigsService: RestaurantConfigsService,
  ) {}

  @Roles(Role.ROOT)
  @Query(() => Restaurant)
  restaurant(
    @Args(
      'uuid',
      { type: () => String },
      new ParseUUIDPipe({ version: UUID_VERSION }),
    )
    uuid: string,
  ): Promise<Restaurant> {
    return this.restaurantService.findByUuid(uuid);
  }

  // Every restaurant (inactive ones too) with its owner, filtered and paginated.
  @Roles(Role.ROOT)
  @Query(() => PaginatedRestaurants)
  restaurants(
    @Args('filter', { type: () => RestaurantsFilterInput, nullable: true })
    filter: RestaurantsFilterInput = new RestaurantsFilterInput(),
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput = new PaginationInput(),
  ): Promise<PaginatedRestaurants> {
    return this.restaurantService.findPage(filter, pagination);
  }

  // OwnerRestaurant: the Restaurant fields plus the owner-only ones (guests' Wi-Fi).
  @Roles(Role.OWNER)
  @Query(() => OwnerRestaurant)
  myRestaurant(@CurrentUser() user: AuthUser): Promise<Restaurant> {
    return this.restaurantService.findByUuid(getOwnRestaurantUuid(user));
  }

  // 3D dishes the session's restaurant may have and how many it already uses.
  @Roles(Role.OWNER)
  @Query(() => ArQuota)
  myArQuota(@CurrentUser() user: AuthUser): Promise<ArQuota> {
    return this.restaurantService.getArQuota(getOwnRestaurantId(user));
  }

  // The owner account (`args.owner`, required) is created in the same transaction.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  createRestaurant(
    @Args('args') args: CreateRestaurantInput,
  ): Promise<SuccessReponse> {
    return this.restaurantService.create(args);
  }

  // Deactivates an owner (uuid of the user): it can no longer sign in and its
  // restaurant becomes inactive.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  deactivateOwner(
    @Args(
      'uuid',
      { type: () => String },
      new ParseUUIDPipe({ version: UUID_VERSION }),
    )
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.setOwnerActive(uuid, false);
  }

  // Reactivates an owner and its restaurant.
  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  activateOwner(
    @Args(
      'uuid',
      { type: () => String },
      new ParseUUIDPipe({ version: UUID_VERSION }),
    )
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.setOwnerActive(uuid, true);
  }

  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  updateRestaurant(
    @Args(
      'uuid',
      { type: () => String },
      new ParseUUIDPipe({ version: UUID_VERSION }),
    )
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
    return this.restaurantService.update(getOwnRestaurantUuid(user), args);
  }

  // The enum type already rejects any other value.
  @Roles(Role.OWNER)
  @Mutation(() => RestaurantConfig)
  updateMyMenuTemplate(
    @CurrentUser() user: AuthUser,
    @Args('template', { type: () => MenuTemplate }) template: MenuTemplate,
  ): Promise<RestaurantConfig> {
    return this.restaurantConfigsService.updateMenuTemplate(
      getOwnRestaurantId(user),
      template,
    );
  }

  @Roles(Role.ROOT)
  @Mutation(() => SuccessReponse)
  removeRestaurant(
    @Args(
      'uuid',
      { type: () => String },
      new ParseUUIDPipe({ version: UUID_VERSION }),
    )
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.restaurantService.remove(uuid);
  }
}
