import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Config } from './config.js';

export interface StoredBlob { sha256: string; bytes: number; blobKey: string }
export interface Storage {
  readonly driver: 'local' | 's3';
  /** Content-addressed: the key is derived from the sha256 of the bytes. */
  putFile(filePath: string, ext?: string): Promise<StoredBlob>;
  putBuffer(buf: Buffer, ext?: string): Promise<StoredBlob>;
  exists(blobKey: string): Promise<boolean>;
  stat(blobKey: string): Promise<{ bytes: number } | null>;
  createReadStream(blobKey: string, range?: { start: number; end: number }): Promise<Readable>;
  /** Local path for processing (downloads from S3 into tmp when needed). Call `release` when done. */
  localPath(blobKey: string): Promise<{ path: string; release: () => Promise<void> }>;
  /** For S3: short-lived presigned URL. Local returns null. */
  signedUrl(blobKey: string, ttlSec: number, mime?: string): Promise<string | null>;
  remove(blobKey: string): Promise<void>;
  usedBytes?(): Promise<number>;
}

export const blobKeyFor = (sha: string, ext = '') => `${sha.slice(0, 2)}/${sha.slice(2, 4)}/${sha}${ext}`;

export async function sha256File(p: string): Promise<{ sha256: string; bytes: number }> {
  const h = crypto.createHash('sha256');
  let bytes = 0;
  await pipeline(fs.createReadStream(p), async function* (src) { for await (const chunk of src) { h.update(chunk as Buffer); bytes += (chunk as Buffer).length; yield chunk; } }, fs.createWriteStream('/dev/null'));
  return { sha256: h.digest('hex'), bytes };
}

class LocalStorage implements Storage {
  readonly driver = 'local' as const;
  constructor(private root: string, private tmp: string) {}
  private abs(key: string) { return path.join(this.root, key); }
  async putFile(filePath: string, ext = ''): Promise<StoredBlob> {
    const { sha256, bytes } = await sha256File(filePath);
    const blobKey = blobKeyFor(sha256, ext);
    const dest = this.abs(blobKey);
    if (!(await this.exists(blobKey))) {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      const part = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
      await fsp.copyFile(filePath, part);
      await fsp.rename(part, dest);
    }
    return { sha256, bytes, blobKey };
  }
  async putBuffer(buf: Buffer, ext = ''): Promise<StoredBlob> {
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const blobKey = blobKeyFor(sha256, ext);
    const dest = this.abs(blobKey);
    if (!(await this.exists(blobKey))) {
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      const part = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
      await fsp.writeFile(part, buf);
      await fsp.rename(part, dest);
    }
    return { sha256, bytes: buf.length, blobKey };
  }
  async exists(k: string) { try { await fsp.access(this.abs(k)); return true; } catch { return false; } }
  async stat(k: string) { try { const s = await fsp.stat(this.abs(k)); return { bytes: s.size }; } catch { return null; } }
  async createReadStream(k: string, range?: { start: number; end: number }) { return fs.createReadStream(this.abs(k), range); }
  async localPath(k: string) { return { path: this.abs(k), release: async () => {} }; }
  async signedUrl() { return null; }
  async remove(k: string) { await fsp.rm(this.abs(k), { force: true }); }
}

class S3Storage implements Storage {
  readonly driver = 's3' as const;
  private client: any; private bucket: string; private sdk: any; private presign: any;
  constructor(private cfg: Config) { this.bucket = cfg.S3_BUCKET!; }
  private async init() {
    if (this.client) return;
    this.sdk = await import('@aws-sdk/client-s3');
    this.presign = (await import('@aws-sdk/s3-request-presigner')).getSignedUrl;
    this.client = new this.sdk.S3Client({
      region: this.cfg.S3_REGION, endpoint: this.cfg.S3_ENDPOINT, forcePathStyle: this.cfg.S3_FORCE_PATH_STYLE,
      credentials: this.cfg.S3_ACCESS_KEY_ID ? { accessKeyId: this.cfg.S3_ACCESS_KEY_ID, secretAccessKey: this.cfg.S3_SECRET_ACCESS_KEY! } : undefined,
    });
  }
  async putFile(filePath: string, ext = ''): Promise<StoredBlob> {
    await this.init();
    const { sha256, bytes } = await sha256File(filePath);
    const blobKey = blobKeyFor(sha256, ext);
    if (!(await this.exists(blobKey))) {
      await this.client.send(new this.sdk.PutObjectCommand({ Bucket: this.bucket, Key: blobKey, Body: fs.createReadStream(filePath), ContentLength: bytes }));
    }
    return { sha256, bytes, blobKey };
  }
  async putBuffer(buf: Buffer, ext = ''): Promise<StoredBlob> {
    await this.init();
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const blobKey = blobKeyFor(sha256, ext);
    if (!(await this.exists(blobKey))) await this.client.send(new this.sdk.PutObjectCommand({ Bucket: this.bucket, Key: blobKey, Body: buf }));
    return { sha256, bytes: buf.length, blobKey };
  }
  async exists(k: string) { return (await this.stat(k)) != null; }
  async stat(k: string) {
    await this.init();
    try { const r = await this.client.send(new this.sdk.HeadObjectCommand({ Bucket: this.bucket, Key: k })); return { bytes: Number(r.ContentLength) }; } catch { return null; }
  }
  async createReadStream(k: string, range?: { start: number; end: number }) {
    await this.init();
    const r = await this.client.send(new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: k, Range: range ? `bytes=${range.start}-${range.end}` : undefined }));
    return r.Body as Readable;
  }
  async localPath(k: string) {
    const tmp = path.join(this.cfg.tmpPathAbs, `s3-${crypto.randomBytes(6).toString('hex')}${path.extname(k)}`);
    await fsp.mkdir(this.cfg.tmpPathAbs, { recursive: true });
    await pipeline(await this.createReadStream(k), fs.createWriteStream(tmp));
    return { path: tmp, release: async () => { await fsp.rm(tmp, { force: true }); } };
  }
  async signedUrl(k: string, ttlSec: number, mime?: string) {
    await this.init();
    return this.presign(this.client, new this.sdk.GetObjectCommand({ Bucket: this.bucket, Key: k, ResponseContentType: mime }), { expiresIn: ttlSec });
  }
  async remove(k: string) { await this.init(); await this.client.send(new this.sdk.DeleteObjectCommand({ Bucket: this.bucket, Key: k })); }
}

export function createStorage(cfg: Config): Storage {
  if (cfg.STORAGE_DRIVER === 's3') {
    if (!cfg.S3_BUCKET) { console.error('STORAGE_DRIVER=s3 needs S3_BUCKET'); process.exit(1); }
    return new S3Storage(cfg);
  }
  fs.mkdirSync(cfg.storagePathAbs, { recursive: true });
  fs.mkdirSync(cfg.tmpPathAbs, { recursive: true });
  return new LocalStorage(cfg.storagePathAbs, cfg.tmpPathAbs);
}
