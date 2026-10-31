import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalDiskStorage } from './local-disk.storage.js';

const PUBLIC_BASE_URL = 'http://localhost:3000/files';

describe('LocalDiskStorage', () => {
  let rootDir: string;
  let storage: LocalDiskStorage;

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'local-disk-storage-'));
    storage = new LocalDiskStorage(rootDir, PUBLIC_BASE_URL);
  });

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true });
  });

  it('writes a file under its key, creating the folders, and reads it back', async () => {
    await storage.put(
      'scans/abc/photos/0.jpg',
      Buffer.from('photo'),
      'image/jpeg',
    );

    expect(
      await readFile(join(rootDir, 'scans', 'abc', 'photos', '0.jpg'), 'utf8'),
    ).toBe('photo');
    expect((await storage.read('scans/abc/photos/0.jpg')).toString()).toBe(
      'photo',
    );
  });

  it('replaces the file when the same key is written again', async () => {
    await storage.put(
      'scans/abc/model.glb',
      Buffer.from('first'),
      'model/gltf-binary',
    );
    await storage.put(
      'scans/abc/model.glb',
      Buffer.from('second'),
      'model/gltf-binary',
    );

    expect((await storage.read('scans/abc/model.glb')).toString()).toBe(
      'second',
    );
  });

  it('tells whether a key exists', async () => {
    await storage.put(
      'scans/abc/model.glb',
      Buffer.from('glb'),
      'model/gltf-binary',
    );

    expect(await storage.exists('scans/abc/model.glb')).toBe(true);
    expect(await storage.exists('scans/abc/model.usdz')).toBe(false);
  });

  it('deletes everything under a prefix and nothing else', async () => {
    await storage.put('scans/abc/photos/0.jpg', Buffer.from('0'), 'image/jpeg');
    await storage.put('scans/abc/photos/1.jpg', Buffer.from('1'), 'image/jpeg');
    await storage.put(
      'scans/abc/model.glb',
      Buffer.from('glb'),
      'model/gltf-binary',
    );
    await storage.put(
      'scans/abcd/model.glb',
      Buffer.from('other'),
      'model/gltf-binary',
    );

    await storage.deletePrefix('scans/abc/photos');

    expect(await storage.exists('scans/abc/photos/0.jpg')).toBe(false);
    expect(await storage.exists('scans/abc/photos/1.jpg')).toBe(false);
    expect(await storage.exists('scans/abc/model.glb')).toBe(true);
    expect(await storage.exists('scans/abcd/model.glb')).toBe(true);
  });

  it('deletes a prefix that does not exist without failing', async () => {
    await expect(
      storage.deletePrefix('scans/missing'),
    ).resolves.toBeUndefined();
  });

  it('builds the public URL under the base', () => {
    expect(storage.getPublicUrl('scans/abc/model.glb')).toBe(
      `${PUBLIC_BASE_URL}/scans/abc/model.glb`,
    );
  });

  it('recognises only URLs inside its public base', () => {
    expect(storage.isPublicUrl(`${PUBLIC_BASE_URL}/scans/abc/model.glb`)).toBe(
      true,
    );
    expect(storage.isPublicUrl(`${PUBLIC_BASE_URL}-evil/model.glb`)).toBe(
      false,
    );
    expect(storage.isPublicUrl(PUBLIC_BASE_URL)).toBe(false);
    expect(storage.isPublicUrl('https://cdn.example.com/files/model.glb')).toBe(
      false,
    );
  });

  it.each([
    ['a parent segment', '../outside.jpg'],
    ['a nested parent segment', 'scans/../../outside.jpg'],
    ['a dot segment', 'scans/./model.glb'],
    ['an absolute path', '/etc/passwd'],
    ['a Windows drive', 'C:/Windows/win.ini'],
    ['a backslash', 'scans\\..\\outside.jpg'],
    ['an empty key', ''],
  ])('refuses %s as a key, for every operation', async (_case, key) => {
    await expect(
      storage.put(key, Buffer.from('x'), 'image/jpeg'),
    ).rejects.toThrow(/Invalid storage key|escapes/);
    await expect(storage.read(key)).rejects.toThrow(
      /Invalid storage key|escapes/,
    );
    await expect(storage.deletePrefix(key)).rejects.toThrow(
      /Invalid storage key|escapes/,
    );
    expect(() => storage.getPublicUrl(key)).toThrow(
      /Invalid storage key|escapes/,
    );
  });
});
