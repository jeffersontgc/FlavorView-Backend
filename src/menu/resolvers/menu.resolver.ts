import { Args, Query, Resolver } from '@nestjs/graphql';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../auth/decorators/public.decorator.js';
import { PUBLIC_MENU_INDEX, THROTTLE_LIMITS } from '../../utils/constants.js';
import { PublicMenuRef } from '../models/public-menu-ref.model.js';
import { PublicMenu } from '../models/public-menu.model.js';
import { MenuService } from '../services/menu.service.js';

@Resolver(() => PublicMenu)
export class MenuResolver {
  constructor(private readonly menuService: MenuService) {}

  // What the QR opens (/menu/{slug}): no session, read only.
  @Public()
  @Query(() => PublicMenu)
  publicMenu(@Args('slug', { type: () => String }) slug: string): Promise<PublicMenu> {
    return this.menuService.findBySlug(slug);
  }

  // The menus search engines may list (the web app's sitemap.xml): no session, cached, tighter rate limit.
  @Public()
  @Throttle({ [THROTTLE_LIMITS.GLOBAL.name]: PUBLIC_MENU_INDEX.THROTTLE })
  @Query(() => [PublicMenuRef], { description: `Menus being served, oldest first, at most ${PUBLIC_MENU_INDEX.MAX_REFS}` })
  publicMenuSlugs(): Promise<PublicMenuRef[]> {
    return this.menuService.listMenuRefs();
  }
}
