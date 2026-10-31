import type { Category } from '../../categories/categories.entity.js';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import type { PublicMenu, PublicMenuCategory } from '../models/public-menu.model.js';

const toPublicMenuCategory = (category: Category): PublicMenuCategory => ({
  uuid: category.uuid,
  name: category.name,
  slug: category.slug,
  description: category.description,
});

// Copies field by field: nothing reaches the diner unless listed here.
export const toPublicMenu = (restaurant: Restaurant, categories: Category[]): PublicMenu => ({
  name: restaurant.name,
  slug: restaurant.slug,
  logoUrl: restaurant.logoUrl,
  coverImageUrl: restaurant.coverImageUrl,
  address: restaurant.address,
  city: restaurant.city,
  country: restaurant.country,
  phone: restaurant.phone,
  currency: restaurant.currency,
  supportedCurrencies: restaurant.supportedCurrencies,
  exchangeRate: restaurant.exchangeRate,
  categories: categories.map(toPublicMenuCategory),
});
