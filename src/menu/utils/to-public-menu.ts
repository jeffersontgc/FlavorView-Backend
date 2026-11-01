import type { Category } from '../../categories/categories.entity.js';
import type { DishOptionItem } from '../../dishes/entity/dish_option_items.entity.js';
import type { DishOption } from '../../dishes/entity/dish_options.entity.js';
import type { Dish } from '../../dishes/entity/dishes.entity.js';
import { orderMainFirst, readDishPhotos } from '../../dishes/utils/dish-photos.js';
import type { Restaurant } from '../../restaurants/restaurants.entity.js';
import type {
  PublicMenu,
  PublicMenuCategory,
  PublicMenuDish,
  PublicMenuDishOption,
  PublicMenuDishOptionItem,
} from '../models/public-menu.model.js';

// Every mapper copies field by field: nothing reaches the diner unless listed.

const toPublicMenuDishOptionItem = (item: DishOptionItem): PublicMenuDishOptionItem => ({
  uuid: item.uuid,
  name: item.name,
  additionalPrice: item.additionalPrice,
});

const toPublicMenuDishOption = (option: DishOption): PublicMenuDishOption => ({
  uuid: option.uuid,
  name: option.name,
  isRequired: option.isRequired,
  minSelections: option.minSelections,
  maxSelections: option.maxSelections,
  items: (option.items ?? []).map(toPublicMenuDishOptionItem),
});

// Models stay stored while AR is inactive; they just are not shown.
const toPublicMenuDish = (dish: Dish, isArActive: boolean): PublicMenuDish => ({
  uuid: dish.uuid,
  name: dish.name,
  slug: dish.slug,
  description: dish.description,
  price: dish.price,
  imageUrl: dish.imageUrl,
  imageUrls: orderMainFirst(readDishPhotos(dish)),
  modelGlbUrl: isArActive ? dish.modelGlbUrl : null,
  modelUsdzUrl: isArActive ? dish.modelUsdzUrl : null,
  isAvailable: dish.isAvailable,
  options: (dish.options ?? []).map(toPublicMenuDishOption),
});

const toPublicMenuCategory = (
  category: Category,
  dishes: Dish[],
  isArActive: boolean,
): PublicMenuCategory => ({
  uuid: category.uuid,
  name: category.name,
  slug: category.slug,
  description: category.description,
  dishes: dishes.map((dish) => toPublicMenuDish(dish, isArActive)),
});

// Dishes come in menu order; grouping keeps that order within each category.
const groupByCategoryId = (dishes: Dish[]): Map<number, Dish[]> => {
  const dishesByCategory = new Map<number, Dish[]>();
  for (const dish of dishes) {
    dishesByCategory.set(dish.categoryId, [...(dishesByCategory.get(dish.categoryId) ?? []), dish]);
  }
  return dishesByCategory;
};

// Latest change among the restaurant, its active categories and their live dishes: the same date the menu index
// (RestaurantService.findServingMenuRefs) computes in SQL.
const getLatestChange = (restaurant: Restaurant, categories: Category[], dishes: Dish[]): Date =>
  new Date(
    Math.max(
      restaurant.updatedAt.getTime(),
      ...categories.map((category) => category.updatedAt.getTime()),
      ...dishes.map((dish) => dish.updatedAt.getTime()),
    ),
  );

export const toPublicMenu = (restaurant: Restaurant, categories: Category[], dishes: Dish[]): PublicMenu => {
  const dishesByCategory = groupByCategoryId(dishes);
  return {
    name: restaurant.name,
    slug: restaurant.slug,
    logoUrl: restaurant.logoUrl,
    coverImageUrl: restaurant.coverImageUrl,
    address: restaurant.address,
    city: restaurant.city,
    country: restaurant.country,
    phone: restaurant.phone,
    brandColor: restaurant.brandColor,
    currency: restaurant.currency,
    supportedCurrencies: restaurant.supportedCurrencies,
    exchangeRate: restaurant.exchangeRate,
    categories: categories.map((category) =>
      toPublicMenuCategory(category, dishesByCategory.get(category.id) ?? [], restaurant.arDishesActive),
    ),
    updatedAt: getLatestChange(restaurant, categories, dishes),
  };
};
