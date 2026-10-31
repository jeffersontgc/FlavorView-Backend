import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { Public } from '../../auth/decorators/public.decorator.js';
import { KIRI_WEBHOOK_PATH } from '../../utils/constants.js';
import { KiriWebhookService } from './kiri-webhook.service.js';

// KIRI needs a 200 to stop retrying (3 retries with backoff,
// https://docs.kiriengine.app/category/webhooks/).
@Controller(KIRI_WEBHOOK_PATH)
export class KiriWebhookController {
  constructor(private readonly kiriWebhookService: KiriWebhookService) {}

  // Authenticated by the secret in the path, not by a session.
  @Public()
  @Post(':secret')
  @HttpCode(HttpStatus.OK)
  async receive(
    @Param('secret') secret: string,
    // `unknown`, not a DTO: read by readKiriJobId (see there why).
    @Body() body: unknown,
  ): Promise<{ received: true }> {
    await this.kiriWebhookService.receive(secret, body);
    return { received: true };
  }
}
