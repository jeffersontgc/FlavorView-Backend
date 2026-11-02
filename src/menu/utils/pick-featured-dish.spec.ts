import { pickFeaturedDish } from './pick-featured-dish.js';

const dishes = [
  { id: 1, uuid: 'a' },
  { id: 2, uuid: 'b' },
];

describe('pickFeaturedDish', () => {
  it('picks the dish with the most views', () => {
    expect(
      pickFeaturedDish(dishes, [
        { dishId: 2, views: 9 },
        { dishId: 1, views: 4 },
      ]),
    ).toBe('b');
  });

  it('gives a tie to the dish listed first in the menu, whatever the order of the views', () => {
    expect(
      pickFeaturedDish(dishes, [
        { dishId: 2, views: 5 },
        { dishId: 1, views: 5 },
      ]),
    ).toBe('a');
  });

  it('picks the first dish when there are no views at all', () => {
    expect(pickFeaturedDish(dishes, [])).toBe('a');
  });

  it('treats a dish without views as zero views', () => {
    expect(pickFeaturedDish(dishes, [{ dishId: 2, views: 1 }])).toBe('b');
  });

  it('ignores the views of dishes that are not visible', () => {
    expect(
      pickFeaturedDish(dishes, [
        { dishId: 99, views: 100 },
        { dishId: 1, views: 1 },
      ]),
    ).toBe('a');
    expect(pickFeaturedDish(dishes, [{ dishId: 99, views: 100 }])).toBe('a');
  });

  it('answers null when there is no visible dish', () => {
    expect(pickFeaturedDish([], [])).toBeNull();
    expect(pickFeaturedDish([], [{ dishId: 1, views: 3 }])).toBeNull();
  });
});
