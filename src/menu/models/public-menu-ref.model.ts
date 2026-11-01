import { Field, ObjectType } from '@nestjs/graphql';

/**
 * One public menu in the index search engines read (the web app's
 * sitemap.xml): only what a sitemap entry needs.
 */
@ObjectType()
export class PublicMenuRef {
  @Field(() => String)
  slug: string;

  @Field(() => Date, { description: 'Same value as PublicMenu.updatedAt' })
  updatedAt: Date;

  @Field(() => String, { nullable: true })
  coverImageUrl: string | null;
}
