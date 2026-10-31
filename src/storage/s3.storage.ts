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
import { assertValidStorageKey } from './storage-key.js';

export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';
const NOT_FOUND_STATUS = 404;

export class S3Storage extends FileStorage {
  private readonly client: S3Client;

  constructor(private readonly config: StorageConfig['s3']) {
    super();
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: Boolean(config.endpoint),
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertValidStorageKey(key);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      }),
    );
  }

  getPublicUrl(key: string): string {
    assertValidStorageKey(key);
    return `${this.config.publicBaseUrl}/${key}`;
  }

  isPublicUrl(url: string): boolean {
    return url.startsWith(`${this.config.publicBaseUrl}/`);
  }

  async read(key: string): Promise<Buffer> {
    assertValidStorageKey(key);
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.config.bucket, Key: key }),
    );
    if (!response.Body) throw new Error(`Empty object body: ${key}`);
    return Buffer.from(await response.Body.transformToByteArray());
  }

  async deletePrefix(prefix: string): Promise<void> {
    assertValidStorageKey(prefix);
    const normalizedPrefix = prefix.endsWith('/') ? prefix : `${prefix}/`;
    let continuationToken: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.config.bucket,
          Prefix: normalizedPrefix,
          ContinuationToken: continuationToken,
        }),
      );
      const objects = (page.Contents ?? []).flatMap((item) =>
        item.Key ? [{ Key: item.Key }] : [],
      );
      if (objects.length > 0) {
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.config.bucket,
            Delete: { Objects: objects },
          }),
        );
      }
      continuationToken = page.IsTruncated
        ? page.NextContinuationToken
        : undefined;
    } while (continuationToken);
  }

  async exists(key: string): Promise<boolean> {
    assertValidStorageKey(key);
    try {
      await this.client.send(
        new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }),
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
}
