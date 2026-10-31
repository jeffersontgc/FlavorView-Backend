import { ParseUUIDPipe } from '@nestjs/common';
import {
  Args,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { FileStorage } from '../../storage/file-storage.js';
import type { AuthUser } from '../../types/auth.js';
import { UUID_VERSION } from '../../utils/constants.js';
import { Role } from '../../utils/roles.js';
import { DishScan } from '../dish-scans.entity.js';
import { DishScansService } from '../dish-scans.service.js';
import { SubmitDishScanInput } from '../dto/submit-dish-scan.input.js';
import { DishScanNotice } from '../models/dish-scan-notice.model.js';
import { getScanStage } from '../utils/scan-stage.js';

const uuidArg = (name: string) =>
  Args(name, { type: () => String }, new ParseUUIDPipe({ version: UUID_VERSION }));

/**
 * The owner scans the dishes of their own restaurant: the restaurant always
 * comes from the session, never from the request.
 */
@Resolver(() => DishScan)
export class DishScansResolver {
  constructor(
    private readonly dishScansService: DishScansService,
    private readonly storage: FileStorage,
  ) {}

  // The scan in flight for the dish, or a new one in `capturing`.
  @Roles(Role.OWNER)
  @Mutation(() => DishScan)
  startDishScan(
    @CurrentUser() user: AuthUser,
    @uuidArg('dishUuid') dishUuid: string,
  ): Promise<DishScan> {
    return this.dishScansService.start(user, dishUuid);
  }

  // Idempotent: a scan already sent comes back unchanged.
  @Roles(Role.OWNER)
  @Mutation(() => DishScan)
  submitDishScan(
    @CurrentUser() user: AuthUser,
    @uuidArg('uuid') uuid: string,
    @Args('args') args: SubmitDishScanInput,
  ): Promise<DishScan> {
    return this.dishScansService.submit(user, uuid, args);
  }

  @Roles(Role.OWNER)
  @Mutation(() => DishScan)
  applyDishScan(
    @CurrentUser() user: AuthUser,
    @uuidArg('uuid') uuid: string,
  ): Promise<DishScan> {
    return this.dishScansService.apply(user, uuid);
  }

  @Roles(Role.OWNER)
  @Mutation(() => DishScan)
  discardDishScan(
    @CurrentUser() user: AuthUser,
    @uuidArg('uuid') uuid: string,
  ): Promise<DishScan> {
    return this.dishScansService.discard(user, uuid);
  }

  @Roles(Role.OWNER)
  @Query(() => DishScan)
  myDishScan(
    @CurrentUser() user: AuthUser,
    @uuidArg('uuid') uuid: string,
  ): Promise<DishScan> {
    return this.dishScansService.findOne(user, uuid);
  }

  // Newest first.
  @Roles(Role.OWNER)
  @Query(() => [DishScan])
  myDishScans(
    @CurrentUser() user: AuthUser,
    @uuidArg('dishUuid') dishUuid: string,
  ): Promise<DishScan[]> {
    return this.dishScansService.findByDish(user, dishUuid);
  }

  // Newest scan per dish when it is in progress or ready to review.
  @Roles(Role.OWNER)
  @Query(() => [DishScanNotice])
  myDishScanNotices(@CurrentUser() user: AuthUser): Promise<DishScanNotice[]> {
    return this.dishScansService.findNotices(user);
  }

  @ResolveField(() => String, { nullable: true })
  glbUrl(@Parent() scan: DishScan): string | null {
    return scan.glbKey ? this.storage.getPublicUrl(scan.glbKey) : null;
  }

  @ResolveField(() => String, { nullable: true })
  usdzUrl(@Parent() scan: DishScan): string | null {
    return scan.usdzKey ? this.storage.getPublicUrl(scan.usdzKey) : null;
  }

  @ResolveField(() => Int, {
    description: 'User-facing step (1-5) of the processing screen',
  })
  stage(@Parent() scan: DishScan): number {
    return getScanStage(scan);
  }
}
