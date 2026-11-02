// Input fields that live in `restaurant_configs`; every other field belongs to `restaurants`.
export const CONFIG_FIELDS = [
  'currency',
  'supportedCurrencies',
  'exchangeRate',
  'isActive',
  'arDishesActive',
  'arDishesLimit',
  'brandColor',
] as const;

type ConfigField = (typeof CONFIG_FIELDS)[number];

const isConfigField = (field: string): field is ConfigField =>
  (CONFIG_FIELDS as readonly string[]).includes(field);

export type SplitRestaurantInput<T> = {
  restaurantFields: Omit<T, ConfigField>;
  configFields: Pick<T, Extract<keyof T, ConfigField>>;
};

// Splits a flat restaurant input between the two tables; fields not sent stay out of both parts.
export const splitRestaurantInput = <T extends object>(
  input: T,
): SplitRestaurantInput<T> => {
  const restaurantFields: Record<string, unknown> = {};
  const configFields: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(input)) {
    (isConfigField(field) ? configFields : restaurantFields)[field] = value;
  }
  return {
    restaurantFields:
      restaurantFields as SplitRestaurantInput<T>['restaurantFields'],
    configFields: configFields as SplitRestaurantInput<T>['configFields'],
  };
};
