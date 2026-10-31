import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { FileStorage } from './file-storage.js';
import { resolveKeyPath } from './storage-key.js';

export class LocalDiskStorage extends FileStorage {
  constructor(
    private readonly rootDir: string,
    private readonly publicBaseUrl: string,
  ) {
    super();
  }

  // The content type is derived from the extension when the file is served.
  async put(key: string, body: Buffer, _contentType: string): Promise<void> {
    const filePath = resolveKeyPath(this.rootDir, key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, body);
  }

  getPublicUrl(key: string): string {
    resolveKeyPath(this.rootDir, key);
    return `${this.publicBaseUrl}/${key}`;
  }

  isPublicUrl(url: string): boolean {
    return url.startsWith(`${this.publicBaseUrl}/`);
  }

  // Async so a bad key rejects like every other port call (never a sync throw).
  async read(key: string): Promise<Buffer> {
    return readFile(resolveKeyPath(this.rootDir, key));
  }

  async deletePrefix(prefix: string): Promise<void> {
    await rm(resolveKeyPath(this.rootDir, prefix), {
      recursive: true,
      force: true,
    });
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(resolveKeyPath(this.rootDir, key));
      return true;
    } catch {
      return false;
    }
  }
}
