import { Logger } from '@nestjs/common';
import {
  DISH_SCAN_FAILURE_REASONS,
  PHOTOGRAMMETRY_TIMEOUTS_MS,
} from '../../utils/constants.js';
import {
  PhotogrammetryProvider,
  type PhotogrammetryJob,
  type PhotogrammetryJobStatus,
} from '../photogrammetry-provider.js';
import { PhotogrammetryError } from '../photogrammetry.error.js';
import { extractGlb } from '../utils/extract-glb.js';
import { toKiriError, toKiriUploadError } from './kiri-errors.js';
import {
  KIRI_API_BASE_URL,
  KIRI_ENDPOINTS,
  KIRI_IMAGES_FIELD,
  KIRI_MODEL_STATUS,
  KIRI_PHOTO_CONTENT_TYPE,
  KIRI_UPLOAD_PARAMS,
} from './kiri.constants.js';

export type FetchFunction = typeof fetch;

// Every KIRI answer. `ok` is the success flag: `code` is 0 in the docs, but
// the live balance endpoint answers code 200, so it is not relied on.
interface KiriEnvelope<T> {
  code?: number;
  msg?: string;
  data?: T | null;
  ok?: boolean;
}

interface KiriUploadData {
  serialize: string;
}
interface KiriStatusData {
  serialize: string;
  status: number;
}
interface KiriModelZipData {
  serialize: string;
  modelUrl: string;
}

// Network errors raised before the request reached KIRI: retrying cannot
// create a second job (a timeout or a reset could have).
const PRE_CONNECTION_ERROR_CODES = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'];

const getNetworkErrorCode = (error: unknown): string | undefined =>
  (error as { cause?: { code?: string } } | null)?.cause?.code;

const KIRI_PROCESSING_STATUSES: readonly number[] = [
  KIRI_MODEL_STATUS.UPLOADING,
  KIRI_MODEL_STATUS.PROCESSING,
  KIRI_MODEL_STATUS.QUEUING,
];

const readEnvelope = async <T>(
  response: Response,
): Promise<KiriEnvelope<T>> => {
  try {
    return (await response.json()) as KiriEnvelope<T>;
  } catch {
    return {};
  }
};

/**
 * KIRI Engine photo-scan adapter (https://docs.kiriengine.app). Auth is the
 * `Authorization: Bearer <KIRI_API_KEY>` header; the key is never logged.
 */
export class KiriPhotogrammetryProvider extends PhotogrammetryProvider {
  readonly name = 'kiri';
  private readonly logger = new Logger(KiriPhotogrammetryProvider.name);

  constructor(
    private readonly apiKey: string,
    private readonly fetchFn: FetchFunction = fetch,
  ) {
    super();
  }

  // POST /photo/image, multipart: `imagesFiles` (20-300 JPEGs) + the fixed
  // quality parameters. Returns `data.serialize` as the job id.
  async createJob(photos: Buffer[]): Promise<PhotogrammetryJob> {
    const form = new FormData();
    photos.forEach((photo, index) =>
      form.append(
        KIRI_IMAGES_FIELD,
        new Blob([new Uint8Array(photo)], { type: KIRI_PHOTO_CONTENT_TYPE }),
        `${index}.jpg`,
      ),
    );
    Object.entries(KIRI_UPLOAD_PARAMS).forEach(([name, value]) =>
      form.append(name, value),
    );

    const data = await this.request<KiriUploadData>(
      'upload',
      KIRI_ENDPOINTS.IMAGE_UPLOAD,
      { method: 'POST', body: form },
      PHOTOGRAMMETRY_TIMEOUTS_MS.UPLOAD,
      false,
    );
    if (!data?.serialize) {
      throw new PhotogrammetryError(
        'KIRI upload answered without a serialize',
        false,
        DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      );
    }
    this.logger.log(
      `KIRI job ${data.serialize} created (${photos.length} photos)`,
    );
    return { jobId: data.serialize };
  }

  // GET /model/getStatus: -1 uploading, 0 processing, 3 queuing -> processing;
  // 2 successful -> done; 1 failed and 4 expired -> failed. No progress field.
  async getJob(jobId: string): Promise<PhotogrammetryJobStatus> {
    const data = await this.request<KiriStatusData>(
      'status',
      `${KIRI_ENDPOINTS.MODEL_STATUS}?serialize=${encodeURIComponent(jobId)}`,
      { method: 'GET' },
      PHOTOGRAMMETRY_TIMEOUTS_MS.STATUS,
      true,
    );
    const status = data?.status;

    if (status === KIRI_MODEL_STATUS.SUCCESSFUL) return { state: 'done' };
    if (status === KIRI_MODEL_STATUS.FAILED) {
      return {
        state: 'failed',
        failureReason: DISH_SCAN_FAILURE_REASONS.PROVIDER_FAILED,
      };
    }
    if (status === KIRI_MODEL_STATUS.EXPIRED) {
      return {
        state: 'failed',
        failureReason: DISH_SCAN_FAILURE_REASONS.MODEL_EXPIRED,
      };
    }
    if (status === undefined || !KIRI_PROCESSING_STATUSES.includes(status)) {
      // Undocumented value: keep polling; the 2 h timeout bounds it.
      this.logger.warn(`KIRI job ${jobId}: unknown status ${String(status)}`);
    }
    return { state: 'processing' };
  }

  // GET /model/getModelZip gives a signed link (60 min); the zip holds the .glb.
  async downloadModel(jobId: string): Promise<Buffer> {
    const data = await this.request<KiriModelZipData>(
      'model zip',
      `${KIRI_ENDPOINTS.MODEL_ZIP}?serialize=${encodeURIComponent(jobId)}`,
      { method: 'GET' },
      PHOTOGRAMMETRY_TIMEOUTS_MS.STATUS,
      true,
    );
    if (!data?.modelUrl) {
      throw new PhotogrammetryError(
        `KIRI job ${jobId}: model zip answered without a link`,
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      );
    }

    const archive = await this.fetchModelArchive(jobId, data.modelUrl);
    const glb = extractGlb(archive);
    if (!glb) {
      throw new PhotogrammetryError(
        `KIRI job ${jobId}: the download holds no .glb`,
        false,
        DISH_SCAN_FAILURE_REASONS.MODEL_PROCESSING,
      );
    }
    return glb;
  }

  // The signed link is a plain storage URL: no Authorization header.
  private async fetchModelArchive(
    jobId: string,
    modelUrl: string,
  ): Promise<Buffer> {
    let response: Response;
    try {
      response = await this.fetchFn(modelUrl, {
        signal: AbortSignal.timeout(PHOTOGRAMMETRY_TIMEOUTS_MS.DOWNLOAD),
      });
    } catch (error) {
      throw new PhotogrammetryError(
        `KIRI job ${jobId}: model download failed (${(error as Error).message})`,
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      );
    }
    if (!response.ok) {
      throw new PhotogrammetryError(
        `KIRI job ${jobId}: model download answered HTTP ${response.status}`,
        true,
        DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE,
      );
    }
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * One KIRI API call. Returns `data` on success and throws a
   * PhotogrammetryError otherwise. `isIdempotent` is false for the upload:
   * once its request may have reached KIRI (a timeout, a reset, any answer
   * that is not a known refusal) the job may exist and be charged, so only a
   * connection that never opened is retryable.
   */
  private async request<T>(
    operation: string,
    path: string,
    init: RequestInit,
    timeoutMs: number,
    isIdempotent: boolean,
  ): Promise<T | null | undefined> {
    let response: Response;
    try {
      response = await this.fetchFn(`${KIRI_API_BASE_URL}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${this.apiKey}` },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const isSafeToRetry =
        isIdempotent ||
        PRE_CONNECTION_ERROR_CODES.includes(getNetworkErrorCode(error) ?? '');
      throw new PhotogrammetryError(
        `KIRI ${operation} request failed: ${(error as Error).message}`,
        isSafeToRetry,
        isSafeToRetry
          ? DISH_SCAN_FAILURE_REASONS.PROVIDER_UNAVAILABLE
          : DISH_SCAN_FAILURE_REASONS.UPLOAD_UNCONFIRMED,
      );
    }

    const envelope = await readEnvelope<T>(response);
    if (response.ok && envelope.ok === true) return envelope.data;
    throw isIdempotent
      ? toKiriError(operation, response.status, envelope.code, envelope.msg)
      : toKiriUploadError(response.status, envelope.code, envelope.msg);
  }
}
