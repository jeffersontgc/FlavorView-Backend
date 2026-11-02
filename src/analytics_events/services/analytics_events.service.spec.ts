import { Test } from '@nestjs/testing';
import { validate as isUuid, v4 as uuidv4 } from 'uuid';
import { AnalyticsEventType } from '../../utils/enums/analytics_events.js';
import { DishViewedEvent } from '../events/dish-viewed.event.js';
import { AnalyticsEventsRepository } from '../repositories/analytics-events.repository.js';
import { AnalyticsEventsService } from './analytics_events.service.js';

describe('AnalyticsEventsService', () => {
  let service: AnalyticsEventsService;
  const eventsRepository = { save: vi.fn(async () => undefined) };

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AnalyticsEventsService,
        { provide: AnalyticsEventsRepository, useValue: eventsRepository },
      ],
    }).compile();
    service = moduleRef.get(AnalyticsEventsService);
  });

  it('stores a dish_view event with the ids, session, metadata and the moment of the view', async () => {
    const sessionId = uuidv4();
    const occurredAt = new Date('2026-11-02T10:00:00.000Z');

    await service.recordDishView(
      new DishViewedEvent(
        10,
        3,
        sessionId,
        { platform: 'android' },
        occurredAt,
      ),
    );

    expect(eventsRepository.save).toHaveBeenCalledTimes(1);
    const [saved] = eventsRepository.save.mock.calls[0] as unknown as [
      { uuid: string },
    ];
    expect(isUuid(saved.uuid)).toBe(true);
    expect(saved).toMatchObject({
      restaurantId: 10,
      dishId: 3,
      eventType: AnalyticsEventType.DISH_VIEW,
      sessionId,
      metadata: { platform: 'android' },
      createdAt: occurredAt,
    });
  });

  it('lets the failure of the repository reach the caller (the listener logs it)', async () => {
    eventsRepository.save.mockRejectedValueOnce(new Error('connection lost'));

    await expect(
      service.recordDishView(
        new DishViewedEvent(10, 3, uuidv4(), null, new Date()),
      ),
    ).rejects.toThrow('connection lost');
  });
});
