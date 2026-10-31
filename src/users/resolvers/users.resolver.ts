import { Args, Query, Resolver } from '@nestjs/graphql';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { PaginationInput } from '../../common/dto/pagination.input.js';
import { Role } from '../../utils/roles.js';
import { OwnersFilterInput } from '../dto/owners-filter.input.js';
import { PaginatedUsers } from '../models/paginated-users.model.js';
import { UsersService } from '../services/users.service.js';
import { User } from '../users.entity.js';

@Resolver(() => User)
export class UsersResolver {
  constructor(private readonly usersService: UsersService) {}

  // Every owner account (inactive ones too) with its restaurant, filtered and paginated.
  @Roles(Role.ROOT)
  @Query(() => PaginatedUsers)
  owners(
    @Args('filter', { type: () => OwnersFilterInput, nullable: true })
    filter: OwnersFilterInput = new OwnersFilterInput(),
    @Args('pagination', { type: () => PaginationInput, nullable: true })
    pagination: PaginationInput = new PaginationInput(),
  ): Promise<PaginatedUsers> {
    return this.usersService.findOwnersPage(filter, pagination);
  }
}
