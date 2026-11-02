import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import type { RecordDishViewInput } from '../../analytics_events/dto/record-dish-view.input.js';
import { DishViewedEvent } from '../../analytics_events/events/dish-viewed.event.js';
import { DISH_VIEWED_EVENT } from '../../utils/constants.js';
import { DishViewThrottlerGuard } from '../guards/dish-view-throttler.guard.js';
import { MenuService } from '../services/menu.service.js';
import { DishViewResolver } from './dish-view.resolver.js';

const RESTAURANT_ID = 10;
const DISH_ID = 3;

describe('DishViewResolver', () => {
  let resolver: DishViewResolver;
  const menuService = { findVisibleDish: vi.fn() };
  const eventEmitter = { emit: vi.fn() };
  const input: RecordDishViewInput = {
    slug: 'cafe-nandu',
    dishUuid: uuidv4(),
    sessionId: uuidv4(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishViewResolver,
        { provide: MenuService, useValue: menuService },
        { provide: EventEmitter2, useValue: eventEmitter },
      ],
    })
      // The rate limit is the guard's own concern; it needs the throttler module.
      .overrideGuard(DishViewThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    resolver = moduleRef.get(DishViewResolver);
  });

  it('emits the dish-viewed event for a visible dish and answers true', async () => {
    menuService.findVisibleDish.mockResolvedValueOnce({
      restaurantId: RESTAURANT_ID,
      dishId: DISH_ID,
    });

    await expect(
      resolver.recordDishView({ ...input, platform: 'ios' }),
    ).resolves.toBe(true);

    expect(menuService.findVisibleDish).toHaveBeenCalledWith(
      input.slug,
      input.dishUuid,
    );
    expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
    const [eventName, event] = eventEmitter.emit.mock.calls[0] as [
      string,
      DishViewedEvent,
    ];
    expect(eventName).toBe(DISH_VIEWED_EVENT);
    expect(event).toBeInstanceOf(DishViewedEvent);
    expect(event).toMatchObject({
      restaurantId: RESTAURANT_ID,
      dishId: DISH_ID,
      sessionId: input.sessionId,
      metadata: { platform: 'ios' },
    });
    expect(event.occurredAt).toBeInstanceOf(Date);
  });

  it('records no metadata when the platform is not sent', async () => {
    menuService.findVisibleDish.mockResolvedValueOnce({
      restaurantId: RESTAURANT_ID,
      dishId: DISH_ID,
    });

    await resolver.recordDishView(input);

    const [, event] = eventEmitter.emit.mock.calls[0] as [
      string,
      DishViewedEvent,
    ];
    expect(event.metadata).toBeNull();
  });

  it('answers true and emits nothing for a dish of another restaurant or a hidden one', async () => {
    menuService.findVisibleDish.mockResolvedValueOnce(null);

    await expect(resolver.recordDishView(input)).resolves.toBe(true);

    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });
});
