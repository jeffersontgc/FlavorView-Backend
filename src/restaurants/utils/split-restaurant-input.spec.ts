import { Currency } from '../../utils/enums/restaurants.js';
import { splitRestaurantInput } from './split-restaurant-input.js';

describe('splitRestaurantInput', () => {
  it('sends the config fields to the config and the rest to the restaurant', () => {
    const result = splitRestaurantInput({
      name: 'Café Ñandú',
      currency: Currency.NIO,
      brandColor: '#B4441F',
      slug: 'cafe-nandu',
    });

    expect(result).toEqual({
      restaurantFields: { name: 'Café Ñandú', slug: 'cafe-nandu' },
      configFields: { currency: Currency.NIO, brandColor: '#B4441F' },
    });
  });

  it('routes every money, availability and AR field to the config', () => {
    const { restaurantFields, configFields } = splitRestaurantInput({
      supportedCurrencies: [Currency.NIO, Currency.USD],
      exchangeRate: 36.6,
      isActive: false,
      arDishesActive: true,
      arDishesLimit: 5,
      city: 'Managua',
    });

    expect(Object.keys(configFields).sort()).toEqual([
      'arDishesActive',
      'arDishesLimit',
      'exchangeRate',
      'isActive',
      'supportedCurrencies',
    ]);
    expect(restaurantFields).toEqual({ city: 'Managua' });
  });

  it('leaves out of both parts the fields that were not sent', () => {
    expect(splitRestaurantInput({ name: 'Solo nombre' })).toEqual({
      restaurantFields: { name: 'Solo nombre' },
      configFields: {},
    });
    expect(splitRestaurantInput({})).toEqual({
      restaurantFields: {},
      configFields: {},
    });
  });

  it('keeps null values: they are an explicit choice, not a missing field', () => {
    expect(splitRestaurantInput({ brandColor: null, logoUrl: null })).toEqual({
      restaurantFields: { logoUrl: null },
      configFields: { brandColor: null },
    });
  });
});
