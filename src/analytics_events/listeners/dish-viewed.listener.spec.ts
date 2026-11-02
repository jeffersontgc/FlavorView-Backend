import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { v4 as uuidv4 } from 'uuid';
import { DishViewedEvent } from '../events/dish-viewed.event.js';
import { AnalyticsEventsService } from '../services/analytics_events.service.js';
import { DishViewedListener } from './dish-viewed.listener.js';

describe('DishViewedListener', () => {
  let listener: DishViewedListener;
  const analyticsEventsService = { recordDishView: vi.fn() };
  const event = new DishViewedEvent(
    10,
    3,
    uuidv4(),
    { platform: 'ios' },
    new Date('2026-11-02T10:00:00.000Z'),
  );
  let logError: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    vi.clearAllMocks();
    logError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DishViewedListener,
        { provide: AnalyticsEventsService, useValue: analyticsEventsService },
      ],
    }).compile();
    listener = moduleRef.get(DishViewedListener);
  });

  afterEach(() => {
    logError.mockRestore();
  });

  it('records the view of the dish', async () => {
    analyticsEventsService.recordDishView.mockResolvedValueOnce(undefined);

    await expect(listener.handleDishViewed(event)).resolves.toBeUndefined();

    expect(analyticsEventsService.recordDishView).toHaveBeenCalledWith(event);
    expect(logError).not.toHaveBeenCalled();
  });

  it('resolves without throwing and logs the error when recording fails (nobody awaits a background handler)', async () => {
    const failure = new Error('connection lost');
    analyticsEventsService.recordDishView.mockRejectedValueOnce(failure);

    await expect(listener.handleDishViewed(event)).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining(String(event.dishId)),
      failure.stack,
    );
  });

  it('logs a thrown value that is not an Error', async () => {
    analyticsEventsService.recordDishView.mockRejectedValueOnce('boom');

    await expect(listener.handleDishViewed(event)).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledWith(expect.any(String), 'boom');
  });
});
