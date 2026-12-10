import { Injectable, Logger } from '@nestjs/common';
import { ComplaintStatus } from '@amigo/shared';
import { writeAudit } from '../audit/audit';
import { DatabaseService } from '../database/database.service';
import { NotificationsService, type NewNotification } from '../notifications/notifications.service';

const OPEN = [
  ComplaintStatus.SUBMITTED,
  ComplaintStatus.UNDER_REVIEW,
  ComplaintStatus.ASSIGNED,
  ComplaintStatus.IN_PROGRESS,
  ComplaintStatus.ON_HOLD,
  ComplaintStatus.REOPENED,
];
/** How long a resolved complaint waits before the resident gets a nudge to confirm. */
const REMINDER_AFTER_HOURS = 48;
const BATCH = 200;

interface Due {
  id: string;
  society_id: string;
  complaint_number: string;
  resident_user_id: string;
  assignee_user_id: string | null;
}

/**
 * Time-driven complaint rules. Each method is safe to run on several instances at once: state changes are
 * compare-and-set and notifications are de-duplicated, so a second runner does nothing.
 */
@Injectable()
export class ComplaintJobsService {
  private readonly log = new Logger('ComplaintJobs');
  constructor(private readonly db: DatabaseService) {}

  /** Closes RESOLVED complaints the resident never answered, for societies that chose an auto-close period. */
  async autoClose(): Promise<number> {
    const societies = await this.db.system((tx) =>
      tx.society.findMany({
        where: { autoCloseDays: { not: null }, status: 'ACTIVE' },
        select: { id: true, autoCloseDays: true },
      }),
    );
    let closed = 0;
    for (const s of societies) {
      const days = s.autoCloseDays!;
      const cutoff = new Date(Date.now() - days * 86_400_000);
      const ready = await this.db.system((tx) =>
        tx.complaint.findMany({
          where: { societyId: s.id, status: ComplaintStatus.RESOLVED, resolvedAt: { lt: cutoff } },
          select: { id: true, complaintNumber: true, resident: { select: { userId: true } } },
          take: BATCH,
        }),
      );
      for (const c of ready) {
        const did = await this.db.system(async (tx) => {
          const claimed = await tx.complaint.updateMany({
            where: { id: c.id, status: ComplaintStatus.RESOLVED },
            data: { status: ComplaintStatus.CLOSED, closedAt: new Date() },
          });
          if (claimed.count !== 1) return false; // the resident confirmed or reopened in the meantime
          const history = await tx.complaintStatusHistory.create({
            data: {
              societyId: s.id,
              complaintId: c.id,
              fromStatus: ComplaintStatus.RESOLVED,
              toStatus: ComplaintStatus.CLOSED,
              changedById: null,
              reason: `Closed automatically after ${days} days without a response`,
            },
          });
          await writeAudit(tx, {
            societyId: s.id,
            actorId: null,
            action: 'COMPLAINT_AUTO_CLOSED',
            entityType: 'Complaint',
            entityId: c.id,
            before: { status: ComplaintStatus.RESOLVED },
            after: { status: ComplaintStatus.CLOSED, after_days: days },
          });
          await NotificationsService.create(tx, [
            {
              societyId: s.id,
              userId: c.resident.userId,
              type: 'COMPLAINT_STATUS',
              title: `Complaint ${c.complaintNumber}`,
              message: 'Status: Closed',
              referenceType: 'Complaint',
              referenceId: c.id,
              dedupeKey: `COMPLAINT_STATUS:${c.id}:STATUS:${history.id}`,
            },
          ]);
          return true;
        });
        if (did) closed += 1;
      }
    }
    if (closed) this.log.log(`Auto-closed ${closed} complaint(s)`);
    return closed;
  }

  /** Tells admins (and the assignee) once when a complaint passes its due time. */
  async overdueAlerts(): Promise<number> {
    const due = await this.db.system(
      (tx) =>
        tx.$queryRaw<Due[]>`
        SELECT c.id, c.society_id, c.complaint_number, ru.id AS resident_user_id, au.id AS assignee_user_id
        FROM complaints c
        JOIN memberships rm ON rm.id = c.resident_membership_id
        JOIN users ru ON ru.id = rm.user_id
        LEFT JOIN memberships am ON am.id = c.assignee_membership_id
        LEFT JOIN users au ON au.id = am.user_id
        WHERE c.status::text = ANY(${OPEN as string[]}) AND c.due_at < now()
          AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.reference_id = c.id AND n.type = 'COMPLAINT_OVERDUE')
        ORDER BY c.id LIMIT ${BATCH}`,
    );
    for (const c of due) {
      await this.db.system(async (tx) => {
        const admins = await tx.membership.findMany({
          where: { societyId: c.society_id, role: 'SOCIETY_ADMIN', status: 'ACTIVE' },
          select: { userId: true },
        });
        const people = new Set(admins.map((a) => a.userId));
        if (c.assignee_user_id) people.add(c.assignee_user_id);
        const notes: NewNotification[] = [...people].map((userId) => ({
          societyId: c.society_id,
          userId,
          type: 'COMPLAINT_OVERDUE',
          title: `Complaint ${c.complaint_number}`,
          message: 'This complaint is past its target time',
          referenceType: 'Complaint',
          referenceId: c.id,
          dedupeKey: `COMPLAINT_OVERDUE:${c.id}`,
        }));
        await NotificationsService.create(tx, notes);
      });
    }
    return due.length;
  }

  /** Nudges the resident to confirm a fix they have not answered. */
  async confirmationReminders(): Promise<number> {
    const rows = await this.db.system(
      (tx) =>
        tx.$queryRaw<Due[]>`
        SELECT c.id, c.society_id, c.complaint_number, ru.id AS resident_user_id, NULL::uuid AS assignee_user_id
        FROM complaints c
        JOIN memberships rm ON rm.id = c.resident_membership_id
        JOIN users ru ON ru.id = rm.user_id
        WHERE c.status = 'RESOLVED' AND c.resolved_at < now() - make_interval(hours => ${REMINDER_AFTER_HOURS})
          AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.reference_id = c.id AND n.type = 'COMPLAINT_REMINDER')
        ORDER BY c.id LIMIT ${BATCH}`,
    );
    for (const c of rows) {
      await this.db.system((tx) =>
        NotificationsService.create(tx, [
          {
            societyId: c.society_id,
            userId: c.resident_user_id,
            type: 'COMPLAINT_REMINDER',
            title: `Complaint ${c.complaint_number}`,
            message: 'Please confirm whether the problem is fixed',
            referenceType: 'Complaint',
            referenceId: c.id,
            dedupeKey: `COMPLAINT_REMINDER:${c.id}`,
          },
        ]),
      );
    }
    return rows.length;
  }
}
