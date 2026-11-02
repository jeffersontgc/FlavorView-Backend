import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { getOwnRestaurantId } from '../auth/utils/owner-scope.js';
import { runInTransaction } from '../database/utils/run-in-transaction.js';
import { Dish } from '../dishes/entity/dishes.entity.js';
import { RestaurantConfig } from '../restaurant-configs/restaurant-configs.entity.js';
import { FileStorage } from '../storage/file-storage.js';
import type { AuthUser } from '../types/auth.js';
import {
  DISH_MESSAGES,
  DISH_SCAN_ERROR_CODES,
  DISH_SCAN_LIMITS,
  DISH_SCAN_MESSAGES,
  PG_UNIQUE_VIOLATION,
  RESTAURANT_MESSAGES,
  SCAN_PHOTO,
} from '../utils/constants.js';
import {
  ACTIVE_DISH_SCAN_STATUSES,
  DishScanStatus,
  NOTICE_DISH_SCAN_STATUSES,
  PHOTO_UPLOAD_STATUSES,
  type ScanRing,
} from '../utils/enums/dish-scans.js';
import { DishScanPhoto } from './dish-scan-photos.entity.js';
import { DishScan } from './dish-scans.entity.js';
import { DishScansRepository } from './dish-scans.repository.js';
import type { SubmitDishScanInput } from './dto/submit-dish-scan.input.js';
import { isJpeg } from './utils/is-jpeg.js';
import type { DishScanNotice } from './models/dish-scan-notice.model.js';
import { buildScanPhotoKey, buildScanPrefix } from './utils/scan-keys.js';
import { getScanStage } from './utils/scan-stage.js';

export interface RecordedPhoto {
  index: number;
  photosCount: number;
}

// Scans the owner may discard: still capturing, or finished without being used.
const DISCARDABLE_STATUSES: readonly DishScanStatus[] = [
  DishScanStatus.CAPTURING,
  DishScanStatus.UPLOADING,
  DishScanStatus.READY,
  DishScanStatus.FAILED,
];

interface LockedScanContext {
  scan: DishScan;
  dish: Dish;
  // Config of the restaurant, locked while it is held: it serializes the slot accounting.
  restaurantConfig: RestaurantConfig | null;
}

type DomainErrorType = new (response: string | object) => HttpException;

const isUniqueViolation = (error: unknown): boolean =>
  (error as { driverError?: { code?: string } } | null)?.driverError?.code ===
  PG_UNIQUE_VIOLATION;

// The response carries a machine-readable `code` the admin maps to Spanish
// copy; the Apollo driver only forwards it when `statusCode` is present too.
const throwDomainError = (
  ErrorType: DomainErrorType,
  code: string,
  message: string,
): never => {
  const { statusCode } = new ErrorType(message).getResponse() as {
    statusCode: number;
  };
  throw new ErrorType({ statusCode, code, message });
};

/**
 * Lifecycle of the owner's 3D scans and the AR quota that gates it. Every
 * method takes the session user: a scan or dish of another restaurant is "not
 * found". Locks are always taken in the order restaurant -> dish -> scan, so
 * concurrent operations cannot deadlock.
 */
@Injectable()
export class DishScansService {
  private readonly logger = new Logger(DishScansService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: FileStorage,
    private readonly dishScansRepository: DishScansRepository,
  ) {}

  /**
   * Stores one capture photo of the owner's own scan. Re-sending an index
   * replaces the file and leaves the count as it was: the count comes from
   * the per-index rows, written in the same transaction. The scan row is
   * locked, so concurrent uploads of one index count once.
   */
  recordPhoto(
    user: AuthUser,
    scanUuid: string,
    index: number,
    ring: ScanRing,
    buffer: Buffer,
  ): Promise<RecordedPhoto> {
    const restaurantId = getOwnRestaurantId(user);

    return runInTransaction(this.dataSource, async (manager) => {
      // Another restaurant's scan, or one of a deleted dish, is "not found".
      const { scan } = await this.lockScanContext(
        manager,
        restaurantId,
        scanUuid,
        false,
      );

      if (!(PHOTO_UPLOAD_STATUSES as readonly string[]).includes(scan.status)) {
        throw new ConflictException(DISH_SCAN_MESSAGES.NOT_ACCEPTING_PHOTOS);
      }
      if (!isJpeg(buffer))
        throw new BadRequestException(DISH_SCAN_MESSAGES.NOT_A_JPEG);

      await manager.upsert(DishScanPhoto, { scanId: scan.id, index, ring }, [
        'scanId',
        'index',
      ]);
      // Written inside the transaction: a failed put rolls the row back.
      await this.storage.put(
        buildScanPhotoKey(scan.uuid, index),
        buffer,
        SCAN_PHOTO.CONTENT_TYPE,
      );

      scan.photosCount = await manager.countBy(DishScanPhoto, {
        scanId: scan.id,
      });
      if (scan.status === DishScanStatus.CAPTURING) {
        scan.status = DishScanStatus.UPLOADING;
      }
      await manager.update(
        DishScan,
        { id: scan.id },
        { photosCount: scan.photosCount, status: scan.status },
      );
      this.logger.debug(`Scan ${scan.uuid}: photo ${index} (${ring}) stored`);
      return { index, photosCount: scan.photosCount };
    });
  }

  /**
   * Creates a scan in `capturing` for a dish of the owner, or returns the one
   * already in flight. The partial unique index settles two concurrent calls:
   * the loser re-reads the winner's scan.
   */
  async start(user: AuthUser, dishUuid: string): Promise<DishScan> {
    const restaurantId = getOwnRestaurantId(user);
    const manager = this.dataSource.manager;
    const dish = await this.findOwnDish(manager, restaurantId, dishUuid);
    const restaurantConfig = await manager.findOne(RestaurantConfig, {
      where: { restaurantId },
    });
    if (!restaurantConfig)
      throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
    this.assertArActive(restaurantConfig);

    const activeScan = await this.findActiveScan(manager, dish.id);
    if (activeScan) return activeScan;

    await this.assertSentScansBelowCap(manager, dish.id);
    // Advisory here; `submit` re-checks under the restaurant lock.
    if (!dish.arSlotConsumedAt) {
      await this.assertSlotAvailable(manager, restaurantConfig);
    }

    try {
      return await manager.save(
        manager.create(DishScan, {
          uuid: uuidv4(),
          dishId: dish.id,
          restaurantId,
        }),
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const winner = await this.findActiveScan(manager, dish.id);
      if (!winner) throw error;
      return winner;
    }
  }

  /**
   * Sends the scan to processing: needs the minimum photos, and consumes the
   * dish's slot (if it has none) in a transaction that locks the restaurant,
   * so two dishes cannot both take the last one. Calling it again on a scan
   * that was already sent returns it unchanged.
   */
  async submit(
    user: AuthUser,
    scanUuid: string,
    args: SubmitDishScanInput,
  ): Promise<DishScan> {
    const restaurantId = getOwnRestaurantId(user);

    return runInTransaction(this.dataSource, async (manager) => {
      const { scan, dish, restaurantConfig } = await this.lockScanContext(
        manager,
        restaurantId,
        scanUuid,
        true,
      );
      if (!restaurantConfig)
        throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);

      if (!(PHOTO_UPLOAD_STATUSES as readonly string[]).includes(scan.status)) {
        if (scan.submittedAt && scan.status !== DishScanStatus.DISCARDED)
          return scan;
        return throwDomainError(
          ConflictException,
          DISH_SCAN_ERROR_CODES.NOT_SUBMITTABLE,
          DISH_SCAN_MESSAGES.NOT_SUBMITTABLE,
        );
      }

      this.assertArActive(restaurantConfig);
      if (scan.photosCount < DISH_SCAN_LIMITS.MIN_PHOTOS) {
        throwDomainError(
          BadRequestException,
          DISH_SCAN_ERROR_CODES.NOT_ENOUGH_PHOTOS,
          DISH_SCAN_MESSAGES.NOT_ENOUGH_PHOTOS,
        );
      }
      await this.assertSentScansBelowCap(manager, dish.id);

      const now = new Date();
      if (!dish.arSlotConsumedAt) {
        await this.assertSlotAvailable(manager, restaurantConfig);
        await manager.update(Dish, { id: dish.id }, { arSlotConsumedAt: now });
      }

      Object.assign(scan, {
        status: DishScanStatus.QUEUED,
        plateDiameterCm: args.plateDiameterCm,
        coverage: args.coverage,
        submittedAt: now,
        nextAttemptAt: now,
      });
      return manager.save(scan);
    });
  }

  // A scan of the owner's restaurant, of a live dish in a live category.
  async findOne(user: AuthUser, scanUuid: string): Promise<DishScan> {
    const manager = this.dataSource.manager;
    const scan = await manager.findOne(DishScan, {
      where: { uuid: scanUuid, restaurantId: getOwnRestaurantId(user) },
    });
    if (!scan || !(await this.findAliveDish(manager, scan.dishId, false)))
      throw new NotFoundException(DISH_SCAN_MESSAGES.NOT_FOUND);
    return scan;
  }

  // Scans of one of the owner's dishes, newest first.
  async findByDish(user: AuthUser, dishUuid: string): Promise<DishScan[]> {
    const manager = this.dataSource.manager;
    const dish = await this.findOwnDish(
      manager,
      getOwnRestaurantId(user),
      dishUuid,
    );
    return manager.find(DishScan, {
      where: { dishId: dish.id },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: DISH_SCAN_LIMITS.MAX_LISTED_PER_DISH,
    });
  }

  // Dishes whose newest scan is in progress or ready to review, newest first.
  async findNotices(user: AuthUser): Promise<DishScanNotice[]> {
    const rows = await this.dishScansRepository.findLatestPerDish(
      getOwnRestaurantId(user),
      NOTICE_DISH_SCAN_STATUSES,
      DISH_SCAN_LIMITS.MAX_NOTICES,
    );
    return rows.map(({ providerProgress, processingStartedAt, ...row }) => ({
      ...row,
      stage: getScanStage({
        status: row.status,
        providerProgress,
        processingStartedAt,
      }),
    }));
  }

  /**
   * `ready` -> `applied`: the dish takes the scan's model, and the scan that
   * was applied before goes back to `ready` (it can be applied again). A dish
   * without a slot (its model was removed meanwhile) takes one again, under
   * the restaurant lock, exactly like `submit`.
   */
  async apply(user: AuthUser, scanUuid: string): Promise<DishScan> {
    const restaurantId = getOwnRestaurantId(user);

    return runInTransaction(this.dataSource, async (manager) => {
      const { scan, dish, restaurantConfig } = await this.lockScanContext(
        manager,
        restaurantId,
        scanUuid,
        true,
      );
      if (!restaurantConfig)
        throw new NotFoundException(RESTAURANT_MESSAGES.NOT_FOUND);
      if (scan.status === DishScanStatus.APPLIED) return scan;
      if (scan.status !== DishScanStatus.READY || !scan.glbKey) {
        return throwDomainError(
          ConflictException,
          DISH_SCAN_ERROR_CODES.NOT_READY,
          DISH_SCAN_MESSAGES.NOT_READY,
        );
      }

      await manager.update(
        DishScan,
        { dishId: dish.id, status: DishScanStatus.APPLIED, id: Not(scan.id) },
        { status: DishScanStatus.READY },
      );
      if (!dish.arSlotConsumedAt) {
        await this.assertSlotAvailable(manager, restaurantConfig);
      }
      await manager.update(
        Dish,
        { id: dish.id },
        {
          modelGlbUrl: this.storage.getPublicUrl(scan.glbKey),
          modelUsdzUrl: scan.usdzKey
            ? this.storage.getPublicUrl(scan.usdzKey)
            : null,
          arSlotConsumedAt: dish.arSlotConsumedAt ?? new Date(),
        },
      );
      scan.status = DishScanStatus.APPLIED;
      return manager.save(scan);
    });
  }

  /**
   * Discards a scan that is still being captured, or a finished one that is
   * not applied, and deletes its files. A scan already sent to KIRI and not
   * finished, or the one the dish is using, cannot be discarded. The slot of
   * a sent scan stays consumed.
   */
  async discard(user: AuthUser, scanUuid: string): Promise<DishScan> {
    const restaurantId = getOwnRestaurantId(user);

    const outcome = await runInTransaction(this.dataSource, async (manager) => {
      const { scan } = await this.lockScanContext(
        manager,
        restaurantId,
        scanUuid,
        false,
      );
      if (scan.status === DishScanStatus.DISCARDED)
        return { scan, isNewlyDiscarded: false };
      if (!DISCARDABLE_STATUSES.includes(scan.status)) {
        throwDomainError(
          ConflictException,
          DISH_SCAN_ERROR_CODES.NOT_DISCARDABLE,
          DISH_SCAN_MESSAGES.NOT_DISCARDABLE,
        );
      }

      await manager.delete(DishScanPhoto, { scanId: scan.id });
      Object.assign(scan, {
        status: DishScanStatus.DISCARDED,
        photosCount: 0,
        glbKey: null,
        usdzKey: null,
        sizeBytes: null,
      });
      return { scan: await manager.save(scan), isNewlyDiscarded: true };
    });

    if (outcome.isNewlyDiscarded) await this.deleteFilesOf(outcome.scan.uuid);
    return outcome.scan;
  }

  // Files go after the commit; a failure leaves orphans, never a broken scan.
  private async deleteFilesOf(scanUuid: string): Promise<void> {
    try {
      await this.storage.deletePrefix(buildScanPrefix(scanUuid));
    } catch (error) {
      this.logger.error(
        `Scan ${scanUuid}: files could not be deleted`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async findOwnDish(
    manager: EntityManager,
    restaurantId: number,
    dishUuid: string,
  ): Promise<Dish> {
    const dish = await manager.findOne(Dish, {
      where: { uuid: dishUuid, category: { restaurantId } },
    });
    if (!dish) throw new NotFoundException(DISH_MESSAGES.NOT_FOUND);
    return dish;
  }

  private findActiveScan(
    manager: EntityManager,
    dishId: number,
  ): Promise<DishScan | null> {
    return manager.findOne(DishScan, {
      where: { dishId, status: In([...ACTIVE_DISH_SCAN_STATUSES]) },
    });
  }

  /**
   * Locks restaurant config (optional) -> dish -> scan, in that order, and returns
   * them. The scan is read first without a lock only to learn its dish.
   */
  private async lockScanContext(
    manager: EntityManager,
    restaurantId: number,
    scanUuid: string,
    shouldLockRestaurant: boolean,
  ): Promise<LockedScanContext> {
    const unlockedScan = await manager.findOne(DishScan, {
      where: { uuid: scanUuid, restaurantId },
    });
    if (!unlockedScan)
      throw new NotFoundException(DISH_SCAN_MESSAGES.NOT_FOUND);

    const restaurantConfig = shouldLockRestaurant
      ? await manager.findOne(RestaurantConfig, {
          where: { restaurantId },
          lock: { mode: 'pessimistic_write' },
        })
      : null;
    // A deleted dish (or one of a deleted category) makes its scans unreachable.
    const dish = await this.findAliveDish(manager, unlockedScan.dishId, true);
    if (!dish) throw new NotFoundException(DISH_SCAN_MESSAGES.NOT_FOUND);
    const scan = await manager.findOne(DishScan, {
      where: { id: unlockedScan.id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!scan) throw new NotFoundException(DISH_SCAN_MESSAGES.NOT_FOUND);
    return { scan, dish, restaurantConfig };
  }

  /**
   * The dish, when neither it nor its category is soft-deleted (the inner
   * join adds both deleted_at filters). The lock only takes the dish row.
   */
  private findAliveDish(
    manager: EntityManager,
    dishId: number,
    shouldLock: boolean,
  ): Promise<Dish | null> {
    const query = manager
      .createQueryBuilder(Dish, 'dish')
      .innerJoin('dish.category', 'category')
      .where('dish.id = :dishId', { dishId });
    if (shouldLock) query.setLock('pessimistic_write', undefined, ['dish']);
    return query.getOne();
  }

  private assertArActive(restaurantConfig: RestaurantConfig): void {
    if (!restaurantConfig.arDishesActive) {
      throwDomainError(
        ForbiddenException,
        DISH_SCAN_ERROR_CODES.AR_INACTIVE,
        DISH_SCAN_MESSAGES.AR_INACTIVE,
      );
    }
  }

  // Scans sent to KIRI for the dish, discarded ones included, are capped.
  private async assertSentScansBelowCap(
    manager: EntityManager,
    dishId: number,
  ): Promise<void> {
    const sentScans = await manager.countBy(DishScan, {
      dishId,
      submittedAt: Not(IsNull()),
    });
    if (sentScans >= DISH_SCAN_LIMITS.MAX_SUBMITTED_PER_DISH) {
      throwDomainError(
        ConflictException,
        DISH_SCAN_ERROR_CODES.DISH_SCAN_LIMIT,
        DISH_SCAN_MESSAGES.DISH_SCAN_LIMIT,
      );
    }
  }

  // Live dishes of the restaurant that consumed a slot count against its limit.
  private async assertSlotAvailable(
    manager: EntityManager,
    restaurantConfig: RestaurantConfig,
  ): Promise<void> {
    const used = await manager
      .createQueryBuilder(Dish, 'dish')
      .innerJoin('dish.category', 'category')
      .where('category.restaurantId = :restaurantId', {
        restaurantId: restaurantConfig.restaurantId,
      })
      .andWhere('dish.arSlotConsumedAt IS NOT NULL')
      .getCount();
    if (used >= restaurantConfig.arDishesLimit) {
      throwDomainError(
        ConflictException,
        DISH_SCAN_ERROR_CODES.AR_LIMIT_REACHED,
        DISH_SCAN_MESSAGES.AR_LIMIT_REACHED,
      );
    }
  }
}
