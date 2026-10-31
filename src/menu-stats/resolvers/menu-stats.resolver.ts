import { Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantId } from '../../auth/utils/owner-scope.js';
import type { AuthUser } from '../../types/auth.js';
import { Role } from '../../utils/roles.js';
import { MenuStats } from '../models/menu-stats.model.js';
import { MenuStatsService } from '../services/menu-stats.service.js';

@Resolver()
export class MenuStatsResolver {
  constructor(private readonly menuStatsService: MenuStatsService) {}

  // Figures of the owner's own restaurant (taken from the session).
  @Roles(Role.OWNER)
  @Query(() => MenuStats)
  myMenuStats(@CurrentUser() user: AuthUser): Promise<MenuStats> {
    return this.menuStatsService.getMenuStats(getOwnRestaurantId(user));
  }
}
