import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Tx } from '@amigo/db';
import { UPLOAD_RULES, isAllowedMime, isVideoMime, maxBytesFor, sniffMime } from '@amigo/shared';
import type { TenantContext } from '../common/types';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { STORAGE, type StorageDriver } from '../storage/storage';
import type { PresignDto } from './complaints.dto';
import { parkingScopeFor } from '../parking/scope';
import { bookingScope } from '../services/scope';
import { scopeFor } from './scope';

/** What a file is being attached to. */
export type AttachmentParent =
  | { complaintId: string }
  | { parkingReportId: string }
  | { neighbourCaseId: string }
  | { bookingId: string };

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

const invalid = (message: string) =>
  new BadRequestException({ code: 'INVALID_ATTACHMENT', message });

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
    @Inject(STORAGE) private readonly storage: StorageDriver,
  ) {}

  /** Step 1 of an upload: validates the declared file and hands back a short-lived upload URL. */
  async presign(t: TenantContext, dto: PresignDto) {
    if (!isAllowedMime(dto.content_type)) {
      throw invalid('Only JPEG, PNG or WebP photos and MP4, MOV or WebM videos can be attached.');
    }
    if (dto.size_bytes > maxBytesFor(dto.content_type)) {
      const mb = maxBytesFor(dto.content_type) / (1024 * 1024);
      throw new BadRequestException({
        code: 'PAYLOAD_TOO_LARGE',
        message: `That file is too large. The limit is ${mb} MB.`,
      });
    }
    await this.limiter.hit('upload_presign:user', t.userId, 60, 3600);

    // Server-generated key: the client never influences the path. Always prefixed by the society.
    const key = `${t.societyId}/${randomUUID()}.${EXT[dto.content_type]}`;
    const fileName = [...dto.file_name]
      .map((ch) =>
        ch === '/' || ch === String.fromCharCode(92) || ch.charCodeAt(0) < 32 ? '_' : ch,
      )
      .join('')
      .slice(0, 150);
    const row = await this.db.inSociety(t, (tx) =>
      tx.attachment.create({
        data: {
          societyId: t.societyId,
          fileKey: key,
          fileName,
          contentType: dto.content_type,
          sizeBytes: dto.size_bytes,
          uploadedById: t.userId,
        },
      }),
    );
    const upload = this.storage.presignUpload(key, dto.content_type, maxBytesFor(dto.content_type));
    return {
      attachment_id: row.id,
      upload_url: upload.url,
      method: upload.method,
      headers: upload.headers,
      expires_in: upload.expiresIn,
    };
  }

  /**
   * Attaches uploaded files to a complaint. Re-verifies everything server-side: the caller uploaded them,
   * they are not already used, the bytes exist, the size is within the limit, and the real file type matches.
   */
  async claim(tx: Tx, t: TenantContext, ids: string[], parent: AttachmentParent): Promise<void> {
    const unique = [...new Set(ids)];
    const rows = await tx.attachment.findMany({
      where: {
        id: { in: unique },
        uploadedById: t.userId,
        complaintId: null,
        parkingReportId: null,
        neighbourCaseId: null,
        bookingId: null,
      },
    });
    if (rows.length !== unique.length)
      throw invalid('One of the attachments is not valid. Please upload it again.');

    const existing = await tx.attachment.findMany({
      where: parent,
      select: { contentType: true },
    });
    const all = [...existing.map((e) => e.contentType), ...rows.map((r) => r.contentType)];
    if (all.length > UPLOAD_RULES.maxAttachmentsPerComplaint) {
      throw invalid(
        `You can attach up to ${UPLOAD_RULES.maxAttachmentsPerComplaint} files to a complaint.`,
      );
    }
    if (all.filter(isVideoMime).length > UPLOAD_RULES.maxVideosPerComplaint) {
      throw invalid('You can attach only one video to a complaint.');
    }

    for (const r of rows) {
      const stat = await this.storage.stat(r.fileKey);
      if (!stat) throw invalid('A file did not finish uploading. Please upload it again.');
      if (stat.size > maxBytesFor(r.contentType)) {
        await this.storage.remove(r.fileKey);
        throw invalid('A file is larger than allowed.');
      }
      const head = await this.storage.readHead(r.fileKey, 32);
      const real = head ? sniffMime(head) : null;
      if (real !== r.contentType) {
        await this.storage.remove(r.fileKey);
        throw invalid('A file is not the type it claims to be and was rejected.');
      }
      await tx.attachment.update({
        where: { id: r.id },
        data: { ...parent, sizeBytes: stat.size },
      });
    }
  }

  /** Signs a download link for a file the CALLER HAS ALREADY BEEN AUTHORISED to see. Does no access check of its own. */
  signedUrl(file: { fileKey: string; fileName: string; contentType: string }) {
    const link = this.storage.presignDownload(file.fileKey, file.fileName, file.contentType);
    return { url: link.url, expires_in: link.expiresIn };
  }

  /**
   * Short-lived download link for complaint, parking and service-booking files. Files on confidential neighbour cases are deliberately
   * NOT served here: they have their own endpoint with its own access rules and audit trail.
   */
  async downloadUrl(t: TenantContext, id: string) {
    const row = await this.db.inSociety(t, async (tx) => {
      const bookings = await bookingScope(tx, t);
      const a = await tx.attachment.findFirst({
        where: {
          id,
          OR: [
            { complaintId: { not: null }, complaint: { is: scopeFor(t) } },
            { parkingReportId: { not: null }, parkingReport: { is: parkingScopeFor(t) } },
            { bookingId: { not: null }, booking: { is: bookings } },
          ],
        },
      });
      return a;
    });
    if (!row) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Attachment not found' });
    const link = this.storage.presignDownload(row.fileKey, row.fileName, row.contentType);
    return { url: link.url, expires_in: link.expiresIn };
  }

  /** Removes files that were uploaded but never attached to a complaint (abandoned forms), and their stored bytes. */
  async purgeOrphans(olderThanHours = 24): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanHours * 3600_000);
    const orphans = await this.db.system((tx) =>
      tx.attachment.findMany({
        where: {
          complaintId: null,
          parkingReportId: null,
          neighbourCaseId: null,
          bookingId: null,
          createdAt: { lt: cutoff },
        },
        select: { id: true, fileKey: true },
        take: 500,
      }),
    );
    for (const o of orphans) {
      await this.storage.remove(o.fileKey).catch(() => undefined);
    }
    if (orphans.length) {
      await this.db.system((tx) =>
        tx.attachment.deleteMany({
          where: {
            id: { in: orphans.map((o) => o.id) },
            complaintId: null,
            parkingReportId: null,
            neighbourCaseId: null,
            bookingId: null,
          },
        }),
      );
    }
    return orphans.length;
  }
}
