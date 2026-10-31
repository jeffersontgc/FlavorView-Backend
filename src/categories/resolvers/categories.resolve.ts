import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantId } from '../../auth/utils/owner-scope.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import type { AuthUser } from '../../types/auth.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { SuccessReponse } from '../../utils/success.js';
import { Category } from '../categories.entity.js';
import { CategoriesFilterInput } from '../dto/categories-filter.input.js';
import { CreateCategoryInput } from '../dto/create-category.input.js';
import { UpdateCategoryInput } from '../dto/update-category.input.js';
import { PaginatedCategoryOverviews } from '../models/category-overview.model.js';
import { PaginatedCategories } from '../models/paginated-categories.model.js';
import { CategoriesService } from '../services/categories.service.js';

/**
 * The owner manages the categories of their own restaurant: the restaurant
 * always comes from the session, never from the request.
 */
@Resolver(() => Category)
export class CategoriesResolver {
  constructor(private readonly categoriesService: CategoriesService) {}

  // Console: every category of every restaurant with its dish count.
  @Roles(Role.ROOT)
  @Query(() => PaginatedCategoryOverviews)
  categories(
    @Args('filter', { type: () => CategoriesFilterInput, nullable: true })
    filter: CategoriesFilterInput = new CategoriesFilterInput(),
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput = new PaginationInput(),
  ): Promise<PaginatedCategoryOverviews> {
    return this.categoriesService.findOverviewPage(filter, pagination);
  }

  // Every category of the owner's restaurant (inactive ones too), paginated.
  @Roles(Role.OWNER)
  @Query(() => PaginatedCategories)
  myCategories(
    @CurrentUser() user: AuthUser,
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput = new PaginationInput(),
  ): Promise<PaginatedCategories> {
    return this.categoriesService.findPage(getOwnRestaurantId(user), pagination);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  createCategory(
    @CurrentUser() user: AuthUser,
    @Args('args') args: CreateCategoryInput,
  ): Promise<SuccessReponse> {
    return this.categoriesService.create(getOwnRestaurantId(user), args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  updateCategory(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
    @Args('args') args: UpdateCategoryInput,
  ): Promise<SuccessReponse> {
    return this.categoriesService.update(getOwnRestaurantId(user), uuid, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => SuccessReponse)
  removeCategory(
    @CurrentUser() user: AuthUser,
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<SuccessReponse> {
    return this.categoriesService.remove(getOwnRestaurantId(user), uuid);
  }
}
