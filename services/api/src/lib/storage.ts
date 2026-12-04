import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config.js';
import { logger } from './logger.js';

export interface StoredObject {
  key: string;
  size: number;
}

export interface StorageDriver {
  save(key: string, data: Buffer, contentType: string): Promise<void>;
  read(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
  signedUrl(key: string, expiresInSeconds: number): Promise<string | null>;
  healthCheck(): Promise<{ status: 'ok' | 'degraded'; detail?: string }>;
}

function safeExtension(fileName: string): string {
  const extension = extname(fileName).toLowerCase();
  return /^\.[a-z0-9]{1,8}$/.test(extension) ? extension : '';
}

export function buildStorageKey(scope: 'claims' | 'policies', parentId: string, fileName: string): string {
  const date = new Date();
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${scope}/${parentId}/${year}/${month}/${randomUUID()}${safeExtension(fileName)}`;
}

const localRoot = resolve(process.cwd(), config.storage.dir);

const localStorage: StorageDriver = {
  async save(key, data) {
    const target = resolve(localRoot, key);
    if (!target.startsWith(localRoot)) throw new Error('Refusing to write outside the storage root');
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, data, { mode: 0o600 });
  },
  async read(key) {
    const target = resolve(localRoot, key);
    if (!target.startsWith(localRoot)) throw new Error('Refusing to read outside the storage root');
    return createReadStream(target);
  },
  async remove(key) {
    const target = resolve(localRoot, key);
    if (!target.startsWith(localRoot)) throw new Error('Refusing to delete outside the storage root');
    await unlink(target).catch(() => undefined);
  },
  async signedUrl() {
    return null;
  },
  async healthCheck() {
    try {
      await mkdir(localRoot, { recursive: true });
      return { status: 'ok' };
    } catch (error) {
      return { status: 'degraded', detail: error instanceof Error ? error.message : 'unknown' };
    }
  },
};

let s3Client: S3Client | null = null;
function getS3(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: config.storage.s3.region,
      endpoint: config.storage.s3.endpoint,
      forcePathStyle: config.storage.s3.forcePathStyle,
      credentials: {
        accessKeyId: config.storage.s3.accessKey,
        secretAccessKey: config.storage.s3.secretKey,
      },
    });
  }
  return s3Client;
}

const s3Storage: StorageDriver = {
  async save(key, data, contentType) {
    await getS3().send(
      new PutObjectCommand({
        Bucket: config.storage.s3.bucket,
        Key: key,
        Body: data,
        ContentType: contentType,
        ServerSideEncryption: 'AES256',
      }),
    );
  },
  async read(key) {
    const response = await getS3().send(
      new GetObjectCommand({ Bucket: config.storage.s3.bucket, Key: key }),
    );
    if (!response.Body) throw new Error('Object body missing');
    const bytes = await response.Body.transformToByteArray();
    return Readable.from(Buffer.from(bytes));
  },
  async remove(key) {
    await getS3().send(new DeleteObjectCommand({ Bucket: config.storage.s3.bucket, Key: key }));
  },
  async signedUrl(key, expiresInSeconds) {
    return getSignedUrl(
      getS3(),
      new GetObjectCommand({ Bucket: config.storage.s3.bucket, Key: key }),
      { expiresIn: expiresInSeconds },
    );
  },
  async healthCheck() {
    try {
      await getS3().send(new GetObjectCommand({ Bucket: config.storage.s3.bucket, Key: '__healthcheck__' }));
      return { status: 'ok' };
    } catch (error) {
      const name = (error as { name?: string }).name;
      // A missing key still proves connectivity/authentication.
      if (name === 'NoSuchKey' || name === 'NotFound') return { status: 'ok' };
      return { status: 'degraded', detail: name ?? 's3 unreachable' };
    }
  },
};

export const storage: StorageDriver = config.storage.driver === 's3' ? s3Storage : localStorage;

export async function storageHealth(): Promise<{ status: 'ok' | 'degraded'; detail?: string }> {
  try {
    return await storage.healthCheck();
  } catch (error) {
    logger.warn({ err: error }, 'Storage health check failed');
    return { status: 'degraded', detail: 'health check error' };
  }
}
