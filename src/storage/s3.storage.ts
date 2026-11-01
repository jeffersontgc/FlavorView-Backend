import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import { FileStorage } from './file-storage.js';
import type { StorageConfig } from './storage.config.js';
import { assertValidStorageKey, isPrivateStorageKey } from './storage-key.js';

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
// Capture photos are replaced in place (same index, same key) and never public.
export const PRIVATE_CACHE_CONTROL = 'private, no-cache';
// S3-compatible stores (Supabase, R2): checksums only where the operation
// requires one, as the SDK did before its 2025 default.
const CHECKSUM_MODE = 'WHEN_REQUIRED';
const NOT_FOUND_STATUS = 404;

/**
 * Two buckets: models (public, served at `publicBaseUrl`) and scan photos
 * (private). The key decides: one with a `photos` segment is private.
 */
export class S3Storage extends FileStorage {
  private readonly client: S3Client;

  constructor(private readonly config: StorageConfig['s3']) {
    super();
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      // Custom endpoints (Supabase, R2) address the bucket in the path.
      forcePathStyle: Boolean(config.endpoint),
      requestChecksumCalculation: CHECKSUM_MODE,
      responseChecksumValidation: CHECKSUM_MODE,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertValidStorageKey(key);
    const isPrivate = isPrivateStorageKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucketOf(key),
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: isPrivate
          ? PRIVATE_CACHE_CONTROL
          : IMMUTABLE_CACHE_CONTROL,
      }),
    );
  }

  // A private key has no public URL: asking for one is a bug.
  getPublicUrl(key: string): string {
    assertValidStorageKey(key);
    if (isPrivateStorageKey(key)) {
      throw new Error(`Private storage key has no public URL: ${key}`);
    }
    return `${this.config.publicBaseUrl}/${key}`;
  }

  isPublicUrl(url: string): boolean {
    return url.startsWith(`${this.config.publicBaseUrl}/`);
  }

  async read(key: string): Promise<Buffer> {
    assertValidStorageKey(key);
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucketOf(key), Key: key }),
    );
    if (!response.Body) throw new Error(`Empty object body: ${key}`);
    return Buffer.from(await response.Body.transformToByteArray());
  }

  // A scan folder spans both buckets (models + photos); a photos folder only the private one.
  async deletePrefix(prefix: string): Promise<void> {
    assertValidStorageKey(prefix);
    const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
    const buckets = isPrivateStorageKey(prefix)
      ? [this.config.privateBucket]
      : [this.config.bucket, this.config.privateBucket];
    for (const bucket of buckets) {
      await this.deleteBucketPrefix(bucket, normalizedPrefix);
    }
  }

  async exists(key: string): Promise<boolean> {
    assertValidStorageKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucketOf(key), Key: key }),
      );
      return true;
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        error.$metadata.httpStatusCode === NOT_FOUND_STATUS
      ) {
        return false;
      }
      throw error;
    }
  }

  private bucketOf(key: string): string {
    return isPrivateStorageKey(key)
      ? this.config.privateBucket
      : this.config.bucket;
  }

  private async deleteBucketPrefix(
    bucket: string,
    prefix: string,
  ): Promise<void> {
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );
      const objects = (page.Contents ?? []).flatMap((item) =>
        item.Key ? [{ Key: item.Key }] : [],
      );
      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: objects },
          }),
        );
      }
      continuationToken = page.IsTruncated
        ? page.NextContinuationToken
        : undefined;
    } while (continuationToken);
  }
}
