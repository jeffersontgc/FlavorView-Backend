import { ParseUUIDPipe } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { DashboardStats } from '../models/dashboard-stats.model.js';
import { RestaurantSummary } from '../models/restaurant-summary.model.js';
import { ConsoleService } from '../services/console.service.js';

@Resolver()
export class ConsoleResolver {
  constructor(private readonly consoleService: ConsoleService) {}

  // Counts of one restaurant's categories and dishes (deleted ones excluded).
  @Roles(Role.ROOT)
  @Query(() => RestaurantSummary)
  restaurantSummary(
    @Args('uuid', { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }))
    uuid: string,
  ): Promise<RestaurantSummary> {
    return this.consoleService.getRestaurantSummary(uuid);
  }

  @Roles(Role.ROOT)
  @Query(() => DashboardStats)
  dashboardStats(): Promise<DashboardStats> {
    return this.consoleService.getDashboardStats();
  }
}
