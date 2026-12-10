export const STORAGE = Symbol('STORAGE');

export interface PresignedUpload {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresIn: number;
}

/**
 * Private object storage. Implementations must never make objects publicly readable:
 * access is only through short-lived signed URLs handed out after an authorization check.
 * Local disk is used in development; an S3-compatible driver slots in behind this interface.
 */
export interface StorageDriver {
  presignUpload(key: string, contentType: string, maxBytes: number): PresignedUpload;
  presignDownload(
    key: string,
    fileName: string,
    contentType: string,
  ): { url: string; expiresIn: number };
  stat(key: string): Promise<{ size: number } | null>;
  /** First `bytes` bytes of the object, used to verify the real file type. */
  readHead(key: string, bytes: number): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}
