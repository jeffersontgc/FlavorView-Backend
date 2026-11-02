interface FeaturedCandidate {
  id: number;
  uuid: string;
}

interface DishViews {
  dishId: number;
  views: number;
}

/**
 * The dish with the most views; a tie goes to the one listed first, and with no
 * views at all the first one wins. Views of dishes that are not visible are ignored.
 */
export const pickFeaturedDish = (
  visibleDishes: FeaturedCandidate[],
  views: DishViews[],
): string | null => {
  const viewsByDishId = new Map(
    views.map((entry) => [entry.dishId, entry.views]),
  );
  let featured: FeaturedCandidate | null = null;
  let featuredViews = -1;
  for (const dish of visibleDishes) {
    const dishViews = viewsByDishId.get(dish.id) ?? 0;
    if (dishViews > featuredViews) {
      featured = dish;
      featuredViews = dishViews;
    }
  }
  return featured?.uuid ?? null;
};
