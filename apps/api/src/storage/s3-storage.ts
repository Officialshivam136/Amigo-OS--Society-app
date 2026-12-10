import { createHash, createHmac } from 'node:crypto';
import type { AppConfig } from '../config/env';
import type { PresignedUpload, StorageDriver } from './storage';

const UPLOAD_TTL = 15 * 60; // seconds
const DOWNLOAD_TTL = 5 * 60;
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
const hmac = (key: Buffer | string, s: string) => createHmac('sha256', key).update(s).digest();

/** RFC 3986 encoding, as AWS Signature V4 requires (encodeURIComponent leaves !'()* alone). */
export const awsEncode = (s: string) =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** Each path segment encoded, slashes kept (S3 does not double-encode). */
const encodePath = (path: string) => path.split('/').map(awsEncode).join('/');

const amzDate = (d: Date) => d.toISOString().replace(/[:-]|\.\d{3}/g, '');

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

interface SignInput {
  method: string;
  host: string;
  /** Absolute path, not yet encoded, e.g. /bucket/key or /key. */
  path: string;
  query?: Record<string, string>;
  /** Extra headers to sign (lowercase names). host is always signed. */
  headers?: Record<string, string>;
  payloadHash: string;
  now: Date;
  /** https: unless the endpoint says otherwise (a local MinIO, say). */
  protocol?: string;
}

function canonical(
  input: SignInput,
  query: Record<string, string>,
  headers: Record<string, string>,
) {
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${awsEncode(k)}=${awsEncode(query[k])}`)
    .join('&');
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((n) => `${n}:${headers[n].trim()}\n`).join('');
  const signedHeaders = names.join(';');
  const request = [
    input.method,
    encodePath(input.path),
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join('\n');
  return { request, canonicalQuery, signedHeaders };
}

function signature(creds: S3Credentials, now: Date, canonicalRequest: string) {
  const date = amzDate(now).slice(0, 8);
  const scope = `${date}/${creds.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate(now), scope, sha256hex(canonicalRequest)].join('\n');
  const key = hmac(
    hmac(hmac(hmac(`AWS4${creds.secretAccessKey}`, date), creds.region), 's3'),
    'aws4_request',
  );
  return { scope, sig: createHmac('sha256', key).update(toSign).digest('hex') };
}

/** A presigned URL (query-string authentication). */
export function presignUrl(creds: S3Credentials, input: SignInput, expiresIn: number): string {
  const headers = { host: input.host, ...(input.headers ?? {}) };
  const date = amzDate(input.now);
  const query: Record<string, string> = {
    ...(input.query ?? {}),
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${creds.accessKeyId}/${date.slice(0, 8)}/${creds.region}/s3/aws4_request`,
    'X-Amz-Date': date,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': Object.keys(headers).sort().join(';'),
  };
  const c = canonical(input, query, headers);
  const { sig } = signature(creds, input.now, c.request);
  return `${input.protocol ?? 'https:'}//${input.host}${encodePath(input.path)}?${c.canonicalQuery}&X-Amz-Signature=${sig}`;
}

/** Authorization headers for a request the API makes itself (header authentication). */
export function signHeaders(creds: S3Credentials, input: SignInput): Record<string, string> {
  const headers: Record<string, string> = {
    host: input.host,
    'x-amz-content-sha256': input.payloadHash,
    'x-amz-date': amzDate(input.now),
    ...(input.headers ?? {}),
  };
  const c = canonical(input, input.query ?? {}, headers);
  const { scope, sig } = signature(creds, input.now, c.request);
  return {
    ...headers,
    authorization: `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${c.signedHeaders}, Signature=${sig}`,
  };
}

/**
 * Any S3-compatible bucket (AWS S3, Cloudflare R2, Supabase Storage, MinIO). The bucket must be PRIVATE: browsers
 * only ever get short-lived signed URLs, handed out after an authorization check. Uploads are checked afterwards
 * (size via HEAD, real type via the first bytes) exactly as with local storage, and removed if they fail.
 * Configure CORS on the bucket to allow PUT and GET from the web app origins.
 */
export class S3Storage implements StorageDriver {
  private readonly creds: S3Credentials;
  private readonly base: URL;
  private readonly pathStyle: boolean;
  private readonly bucket: string;

  constructor(
    config: Pick<
      AppConfig,
      'S3_ENDPOINT' | 'S3_REGION' | 'S3_BUCKET' | 'S3_ACCESS_KEY_ID' | 'S3_SECRET_ACCESS_KEY'
    >,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.bucket = config.S3_BUCKET!;
    this.creds = {
      accessKeyId: config.S3_ACCESS_KEY_ID!,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY!,
      region: config.S3_REGION === 'auto' && !config.S3_ENDPOINT ? 'us-east-1' : config.S3_REGION,
    };
    // A custom endpoint (R2, Supabase, MinIO) uses path-style URLs; AWS uses the bucket's own host name.
    this.pathStyle = !!config.S3_ENDPOINT;
    this.base = new URL(
      config.S3_ENDPOINT ?? `https://${this.bucket}.s3.${this.creds.region}.amazonaws.com`,
    );
  }

  private target(key: string) {
    const prefix = this.base.pathname.replace(/\/$/, '');
    return {
      protocol: this.base.protocol,
      host: this.base.host,
      path: this.pathStyle ? `${prefix}/${this.bucket}/${key}` : `${prefix}/${key}`,
    };
  }

  presignUpload(key: string, contentType: string): PresignedUpload {
    const t = this.target(key);
    const url = presignUrl(
      this.creds,
      {
        method: 'PUT',
        ...t,
        // Signing the type means the browser must upload exactly what it declared.
        headers: { 'content-type': contentType },
        payloadHash: 'UNSIGNED-PAYLOAD',
        now: this.clock(),
      },
      UPLOAD_TTL,
    );
    return { url, method: 'PUT', headers: { 'Content-Type': contentType }, expiresIn: UPLOAD_TTL };
  }

  presignDownload(key: string, fileName: string, contentType: string) {
    const safeName = fileName.replace(/[^\w.\- ]/g, '_');
    const url = presignUrl(
      this.creds,
      {
        method: 'GET',
        ...this.target(key),
        query: {
          'response-cache-control': 'private, no-store',
          'response-content-disposition': `inline; filename="${safeName}"`,
          'response-content-type': contentType,
        },
        payloadHash: 'UNSIGNED-PAYLOAD',
        now: this.clock(),
      },
      DOWNLOAD_TTL,
    );
    return { url, expiresIn: DOWNLOAD_TTL };
  }

  private async send(method: string, key: string, headers: Record<string, string> = {}) {
    const t = this.target(key);
    const signed = signHeaders(this.creds, {
      method,
      ...t,
      headers,
      payloadHash: EMPTY_SHA256,
      now: this.clock(),
    });
    const { host: _host, ...sendHeaders } = signed;
    return this.fetchFn(`${t.protocol}//${t.host}${encodePath(t.path)}`, {
      method,
      headers: sendHeaders,
      signal: AbortSignal.timeout(15_000),
    });
  }

  async stat(key: string) {
    const res = await this.send('HEAD', key);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Storage HEAD failed (HTTP ${res.status})`);
    return { size: Number(res.headers.get('content-length') ?? 0) };
  }

  async readHead(key: string, bytes: number) {
    const res = await this.send('GET', key, { range: `bytes=0-${bytes - 1}` });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Storage GET failed (HTTP ${res.status})`);
    return new Uint8Array(await res.arrayBuffer()).slice(0, bytes);
  }

  async remove(key: string) {
    const res = await this.send('DELETE', key);
    if (!res.ok && res.status !== 404)
      throw new Error(`Storage DELETE failed (HTTP ${res.status})`);
  }
}
