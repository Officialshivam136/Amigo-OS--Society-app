import type { Tx } from '@amigo/db';
import type { RequestMeta } from '../common/types';

export interface AuditEntry {
  /** null = platform-level event */
  societyId?: string | null;
  /** null = system */
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string;
  /** Previous / new values for sensitive changes. Never put secrets, OTPs or complaint text here. */
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  meta?: RequestMeta;
}

/** Writes in the caller's transaction, so the audit row commits or rolls back with the change itself. */
export async function writeAudit(tx: Tx, e: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      societyId: e.societyId ?? null,
      actorId: e.actorId ?? null,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      before: e.before as never,
      after: e.after as never,
      requestId: e.meta?.requestId,
      ip: e.meta?.ip,
    },
  });
}
