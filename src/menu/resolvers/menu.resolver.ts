import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { Public } from '../../auth/decorators/public.decorator.js';
import { Roles } from '../../auth/decorators/roles.decorator.js';
import { getOwnRestaurantUuid } from '../../auth/utils/owner-scope.js';
import type { AuthUser } from '../../types/auth.js';
import { PUBLIC_MENU_INDEX, THROTTLE_LIMITS } from '../../utils/constants.js';
import { MenuTemplate } from '../../utils/enums/menu-template.js';
import { Role } from '../../utils/roles.js';
import { PublicMenuRef } from '../models/public-menu-ref.model.js';
import { PublicMenu } from '../models/public-menu.model.js';
import { MenuPreviewTokenService } from '../services/menu-preview-token.service.js';
import { MenuService } from '../services/menu.service.js';

@Resolver(() => PublicMenu)
export class MenuResolver {
  constructor(
    private readonly menuService: MenuService,
    private readonly menuPreviewTokenService: MenuPreviewTokenService,
  ) {}

  // What the QR opens (/menu/{slug}): no session, read only.
  @Public()
  @Query(() => PublicMenu)
  publicMenu(
    @Args('slug', { type: () => String }) slug: string,
  ): Promise<PublicMenu> {
    return this.menuService.findBySlug(slug);
  }

  // The owner's template preview: the token (createMenuPreviewToken) stands in for the active check.
  @Public()
  @Query(() => PublicMenu, {
    description:
      'Menu of the restaurant the token was issued for, with the given template',
  })
  menuPreview(
    @Args('token', { type: () => String }) token: string,
    @Args('template', { type: () => MenuTemplate }) template: MenuTemplate,
  ): Promise<PublicMenu> {
    return this.menuService.findPreview(token, template);
  }

  // Link for the web app to preview templates of the session's restaurant; short-lived.
  @Roles(Role.OWNER)
  @Mutation(() => String)
  createMenuPreviewToken(@CurrentUser() user: AuthUser): string {
    return this.menuPreviewTokenService.sign(getOwnRestaurantUuid(user));
  }

  // The menus search engines may list (the web app's sitemap.xml): no session, cached, tighter rate limit.
  @Public()
  @Throttle({ [THROTTLE_LIMITS.GLOBAL.name]: PUBLIC_MENU_INDEX.THROTTLE })
  @Query(() => [PublicMenuRef], {
    description: `Menus being served, oldest first, at most ${PUBLIC_MENU_INDEX.MAX_REFS}`,
  })
  publicMenuSlugs(): Promise<PublicMenuRef[]> {
    return this.menuService.listMenuRefs();
  }
}
