import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/decorators/public.decorator.js';
import { HEALTH_PATH, HEALTH_STATUS_OK } from '../utils/constants.js';

export interface HealthResponse {
  status: typeof HEALTH_STATUS_OK;
}

/**
 * Liveness probe of the host (Render's health check): answers as soon as the
 * HTTP server is up, with no database or storage call, so it stays cheap.
 */
@Controller(HEALTH_PATH)
export class HealthController {
  @Public()
  @Get()
  check(): HealthResponse {
    return { status: HEALTH_STATUS_OK };
  }
}
