import { Args, Query, Resolver } from '@nestjs/graphql';
import { Public } from '../../auth/decorators/public.decorator.js';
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
}
