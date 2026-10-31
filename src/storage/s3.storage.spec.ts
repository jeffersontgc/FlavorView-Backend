import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import type { MockInstance } from 'vitest';
import { IMMUTABLE_CACHE_CONTROL, S3Storage } from './s3.storage.js';
import type { StorageConfig } from './storage.config.js';

const CONFIG: StorageConfig['s3'] = {
  endpoint: 'https://account.r2.cloudflarestorage.com',
  region: 'auto',
  bucket: 'flavorview',
  accessKeyId: 'test-key-id',
  secretAccessKey: 'test-secret',
  publicBaseUrl: 'https://files.flavorview.app',
};

type SentCommand = { input: Record<string, any> };

const s3Error = (httpStatusCode: number, name: string): S3ServiceException =>
  new S3ServiceException({
    name,
    $fault: 'client',
    $metadata: { httpStatusCode },
  });

describe('S3Storage (mocked client)', () => {
  let storage: S3Storage;
  let send: MockInstance<(command: unknown) => Promise<unknown>>;
  const sent = (
    CommandType: abstract new (...args: any[]) => unknown,
  ): SentCommand[] =>
    send.mock.calls
      .map(([command]) => command)
      .filter((command) => command instanceof CommandType) as SentCommand[];

  beforeEach(() => {
    send = vi.spyOn(S3Client.prototype, 'send') as unknown as MockInstance<
      (command: unknown) => Promise<unknown>
    >;
    storage = new S3Storage(CONFIG);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uploads to the bucket with the content type and the immutable cache header', async () => {
    send.mockResolvedValue({});
    const body = Buffer.from('glb');

    await storage.put('scans/abc/model.glb', body, 'model/gltf-binary');

    expect(sent(PutObjectCommand)[0].input).toEqual({
      Bucket: 'flavorview',
      Key: 'scans/abc/model.glb',
      Body: body,
      ContentType: 'model/gltf-binary',
      CacheControl: IMMUTABLE_CACHE_CONTROL,
    });
  });

  it('reads an object body', async () => {
    send.mockResolvedValue({
      Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) },
    });

    expect(await storage.read('scans/abc/photos/0.jpg')).toEqual(
      Buffer.from([1, 2, 3]),
    );
    expect(sent(GetObjectCommand)[0].input).toEqual({
      Bucket: 'flavorview',
      Key: 'scans/abc/photos/0.jpg',
    });
  });

  it('fails clearly on an object without a body', async () => {
    send.mockResolvedValue({});

    await expect(storage.read('scans/abc/model.glb')).rejects.toThrow(
      'Empty object body: scans/abc/model.glb',
    );
  });

  it('deletes every page of a prefix, scoped to the folder (with a trailing slash)', async () => {
    send.mockImplementation(async (command: unknown) => {
      if (!(command instanceof ListObjectsV2Command)) return {};
      return command.input.ContinuationToken
        ? { Contents: [{ Key: 'scans/abc/photos/2.jpg' }], IsTruncated: false }
        : {
            Contents: [
              { Key: 'scans/abc/photos/0.jpg' },
              { Key: 'scans/abc/photos/1.jpg' },
              {},
            ],
            IsTruncated: true,
            NextContinuationToken: 'page-2',
          };
    });

    await storage.deletePrefix('scans/abc/photos');

    expect(sent(ListObjectsV2Command).map((command) => command.input)).toEqual([
      {
        Bucket: 'flavorview',
        Prefix: 'scans/abc/photos/',
        ContinuationToken: undefined,
      },
      {
        Bucket: 'flavorview',
        Prefix: 'scans/abc/photos/',
        ContinuationToken: 'page-2',
      },
    ]);
    expect(
      sent(DeleteObjectsCommand).map((command) => command.input.Delete.Objects),
    ).toEqual([
      [{ Key: 'scans/abc/photos/0.jpg' }, { Key: 'scans/abc/photos/1.jpg' }],
      [{ Key: 'scans/abc/photos/2.jpg' }],
    ]);
  });

  it('sends no delete for an empty prefix', async () => {
    send.mockResolvedValue({ Contents: [], IsTruncated: false });

    await storage.deletePrefix('scans/abc');

    expect(sent(DeleteObjectsCommand)).toEqual([]);
  });

  it('answers exists from a HEAD: true when found, false on 404', async () => {
    send
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(s3Error(404, 'NotFound'));

    expect(await storage.exists('scans/abc/model.glb')).toBe(true);
    expect(await storage.exists('scans/abc/model.usdz')).toBe(false);
    expect(sent(HeadObjectCommand)[0].input).toEqual({
      Bucket: 'flavorview',
      Key: 'scans/abc/model.glb',
    });
  });

  it('does not hide other errors behind exists = false', async () => {
    send
      .mockRejectedValueOnce(s3Error(403, 'AccessDenied'))
      .mockRejectedValueOnce(new Error('socket hang up'));

    await expect(storage.exists('scans/abc/model.glb')).rejects.toThrow(
      S3ServiceException,
    );
    await expect(storage.exists('scans/abc/model.glb')).rejects.toThrow(
      'socket hang up',
    );
  });

  it('builds public URLs on the public base and recognises only those', () => {
    expect(storage.getPublicUrl('scans/abc/model.usdz')).toBe(
      'https://files.flavorview.app/scans/abc/model.usdz',
    );
    expect(
      storage.isPublicUrl('https://files.flavorview.app/scans/abc/model.glb'),
    ).toBe(true);
    expect(
      storage.isPublicUrl('https://files.flavorview.app.evil.com/model.glb'),
    ).toBe(false);
  });

  it('refuses a malformed key before calling S3', async () => {
    await expect(
      storage.put('../escape.glb', Buffer.from('x'), 'model/gltf-binary'),
    ).rejects.toThrow('Invalid storage key');
    await expect(storage.deletePrefix('scans/../')).rejects.toThrow(
      'Invalid storage key',
    );
    expect(send).not.toHaveBeenCalled();
  });
});
