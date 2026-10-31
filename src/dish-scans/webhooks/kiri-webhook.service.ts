import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { photogrammetryConfig } from '../../photogrammetry/photogrammetry.config.js';
import {
  KIRI_WEBHOOK_MESSAGES,
  KIRI_WEBHOOK_PATH,
} from '../../utils/constants.js';
import { DishScanQueueRepository } from '../worker/dish-scan-queue.repository.js';
import { secretsMatch } from '../../utils/secrets.js';
import { readKiriJobId } from './kiri-webhook.helpers.js';

/**
 * KIRI status notifications. KIRI says requests are signed with a "signing
 * secret" but documents neither the header nor the algorithm, so the request
 * is authenticated by a secret token in the configured URL path instead
 * (`<PUBLIC_API_URL>/webhooks/kiri/<KIRI_WEBHOOK_SECRET>`). The notification
 * only makes the scan due: the worker polls KIRI and does the work, so a
 * repeated or forged-but-authenticated call cannot change a scan by itself.
 */
@Injectable()
export class KiriWebhookService implements OnModuleInit {
  private readonly logger = new Logger(KiriWebhookService.name);

  constructor(
    private readonly queue: DishScanQueueRepository,
    @Inject(photogrammetryConfig.KEY)
    private readonly config: ConfigType<typeof photogrammetryConfig>,
  ) {}

  // The secret is part of the URL to configure in KIRI, so it is not logged.
  onModuleInit(): void {
    const { isEnabled, publicApiUrl } = this.config.webhook;
    this.logger.log(
      isEnabled
        ? `KIRI webhook enabled at ${publicApiUrl}/${KIRI_WEBHOOK_PATH}/<KIRI_WEBHOOK_SECRET>`
        : 'KIRI webhook disabled (no PUBLIC_API_URL): status by polling only',
    );
  }

  async receive(secret: string, body: unknown): Promise<void> {
    // Without a public URL the route does not exist (polling only).
    if (!this.config.webhook.isEnabled) throw new NotFoundException();
    if (!secretsMatch(secret, this.config.webhook.secret)) {
      throw new UnauthorizedException(KIRI_WEBHOOK_MESSAGES.INVALID_SECRET);
    }

    const jobId = readKiriJobId(body);
    if (!jobId) {
      this.logger.warn('KIRI webhook without a serialize; ignored');
      return;
    }
    const isDue = await this.queue.markDueByJobId(jobId);
    this.logger.log(
      `KIRI webhook for job ${jobId}: ${isDue ? 'scan due now' : 'no processing scan'}`,
    );
  }
}
