import { Injectable, Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FileStorage } from '../storage/file-storage.js';
import {
  DishScansRepository,
  type DishScanOwnerFilter,
} from './dish-scans.repository.js';
import { buildScanPrefix } from './utils/scan-keys.js';

/**
 * Ends the scans of a dish that is being deleted (alone or with its
 * category). The status change runs in the caller's transaction; the files go
 * only after it committed, so a rollback never leaves a scan without photos.
 */
@Injectable()
export class DishScanCleanup {
  private readonly logger = new Logger(DishScanCleanup.name);

  constructor(
    private readonly dishScansRepository: DishScansRepository,
    private readonly storage: FileStorage,
  ) {}

  discardActiveScans(
    manager: EntityManager,
    filter: DishScanOwnerFilter,
  ): Promise<string[]> {
    return this.dishScansRepository.discardActiveScans(manager, filter);
  }

  // After the commit; a failure leaves orphan files (logged), never a broken scan.
  async deleteFilesOf(scanUuids: readonly string[]): Promise<void> {
    for (const scanUuid of scanUuids) {
      try {
        await this.storage.deletePrefix(buildScanPrefix(scanUuid));
      } catch (error) {
        this.logger.error(
          `Scan ${scanUuid}: files could not be deleted`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }
}
