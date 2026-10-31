/**
 * Port of the file store (local disk in development, S3/R2 in production).
 * Abstract class so it doubles as the DI token.
 */
export abstract class FileStorage {
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract getPublicUrl(key: string): string;
  abstract read(key: string): Promise<Buffer>;
  abstract deletePrefix(prefix: string): Promise<void>;
  // Lets an upload tell a replacement from a new file without listing.
  abstract exists(key: string): Promise<boolean>;
  // True for a URL this store serves (a scan model applied to a dish), whatever its scheme.
  abstract isPublicUrl(url: string): boolean;
}
