import { createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config/env';
import type { PresignedUpload, StorageDriver } from './storage';

const UPLOAD_TTL = 15 * 60; // seconds
const DOWNLOAD_TTL = 5 * 60;

export interface TokenClaims {
  /** object key */
  k: string;
  /** method */
  m: 'PUT' | 'GET';
  /** expiry, unix seconds */
  e: number;
  /** content type */
  t: string;
  /** max bytes (uploads) */
  x?: number;
  /** download file name */
  f?: string;
}

/** Development storage on local disk with S3-style signed URLs. */
export class LocalStorage implements StorageDriver {
  readonly root: string;
  private readonly secret: Buffer;
  private readonly baseUrl: string;

  constructor(config: AppConfig) {
    this.root = path.resolve(config.STORAGE_DIR);
    // Domain-separated from the access-token key so one secret never serves two purposes.
    this.secret = createHmac('sha256', config.JWT_ACCESS_SECRET)
      .update('amigo-local-storage-v1')
      .digest();
    this.baseUrl = config.PUBLIC_API_URL.replace(/\/$/, '');
    fs.mkdirSync(this.root, { recursive: true });
  }

  // ---------- tokens ----------
  sign(claims: TokenClaims): string {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const sig = createHmac('sha256', this.secret).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  verify(token: string, method: 'PUT' | 'GET'): TokenClaims | null {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = createHmac('sha256', this.secret).update(body).digest();
    const given = Buffer.from(sig, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    try {
      const claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as TokenClaims;
      if (claims.m !== method || claims.e < Math.floor(Date.now() / 1000)) return null;
      return claims;
    } catch {
      return null;
    }
  }

  // ---------- paths ----------
  /** Resolves a key to a file path and refuses anything that would escape the storage root. */
  pathFor(key: string): string {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('Invalid storage key');
    return full;
  }

  // ---------- driver ----------
  presignUpload(key: string, contentType: string, maxBytes: number): PresignedUpload {
    const token = this.sign({
      k: key,
      m: 'PUT',
      e: Math.floor(Date.now() / 1000) + UPLOAD_TTL,
      t: contentType,
      x: maxBytes,
    });
    return {
      url: `${this.baseUrl}/api/v1/storage/upload/${token}`,
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      expiresIn: UPLOAD_TTL,
    };
  }

  presignDownload(key: string, fileName: string, contentType: string) {
    const token = this.sign({
      k: key,
      m: 'GET',
      e: Math.floor(Date.now() / 1000) + DOWNLOAD_TTL,
      t: contentType,
      f: fileName,
    });
    return { url: `${this.baseUrl}/api/v1/storage/download/${token}`, expiresIn: DOWNLOAD_TTL };
  }

  async stat(key: string) {
    try {
      return { size: (await fs.promises.stat(this.pathFor(key))).size };
    } catch {
      return null;
    }
  }

  async readHead(key: string, bytes: number) {
    let handle: fs.promises.FileHandle | undefined;
    try {
      handle = await fs.promises.open(this.pathFor(key), 'r');
      const buf = Buffer.alloc(bytes);
      const { bytesRead } = await handle.read(buf, 0, bytes, 0);
      return new Uint8Array(buf.subarray(0, bytesRead));
    } catch {
      return null;
    } finally {
      await handle?.close();
    }
  }

  async remove(key: string) {
    await fs.promises.rm(this.pathFor(key), { force: true });
  }
}
