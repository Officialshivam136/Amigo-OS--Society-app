import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthContext, RequestMeta } from '../common/types';
import { writeAudit } from '../audit/audit';
import { DatabaseService } from '../database/database.service';
import { RateLimiterService } from '../rate-limit/rate-limiter.service';
import { OtpService } from './otp.service';

/**
 * A person's own rights over their data: download a copy, and have their identity removed.
 *
 * Deleting removes who they are (number, name, email, photo, devices, alerts, sign-ins, vehicle numbers) and ends
 * their access. It keeps what the society needs as its own record (complaints, parking reports, bookings, notices
 * and their comments) so repair history and other people's cases stay whole; those records then show "Deleted user".
 * Which records may be kept, and for how long, is a retention decision still open with legal counsel.
 */
@Injectable()
export class AccountDataService {
  constructor(
    private readonly db: DatabaseService,
    private readonly limiter: RateLimiterService,
    private readonly otp: OtpService,
  ) {}

  /** Everything we hold about this person, as plain data. Only their own records: every query is tied to their ids. */
  async export(userId: string) {
    await this.limiter.hit('account_export:user', userId, 10, 3600);
    return this.db.system(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const memberships = await tx.membership.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: {
          society: { select: { name: true, code: true } },
          flat: {
            select: { flatNumber: true, floorNumber: true, building: { select: { name: true } } },
          },
        },
      });
      const mids = memberships.map((m) => m.id);

      const [
        complaints,
        comments,
        vehicles,
        parking,
        neighbour,
        bookings,
        messages,
        providers,
        notices,
        notifications,
        prefs,
        devices,
      ] = await Promise.all([
        tx.complaint.findMany({
          where: { residentMembershipId: { in: mids } },
          orderBy: { createdAt: 'asc' },
          select: {
            complaintNumber: true,
            title: true,
            description: true,
            status: true,
            priority: true,
            locationType: true,
            locationReference: true,
            feedbackRating: true,
            feedbackComment: true,
            createdAt: true,
            resolvedAt: true,
          },
        }),
        tx.complaintComment.findMany({
          where: { authorId: userId },
          orderBy: { createdAt: 'asc' },
          select: { body: true, visibility: true, createdAt: true },
        }),
        tx.vehicle.findMany({
          where: { ownerMembershipId: { in: mids } },
          select: {
            registrationNumber: true,
            vehicleType: true,
            makeModel: true,
            colour: true,
            status: true,
          },
        }),
        tx.parkingReport.findMany({
          where: { reporterMembershipId: { in: mids } },
          orderBy: { createdAt: 'asc' },
          select: {
            reportNumber: true,
            category: true,
            location: true,
            vehicleRegistration: true,
            description: true,
            status: true,
            createdAt: true,
          },
        }),
        tx.neighbourCase.findMany({
          where: { reporterMembershipId: { in: mids } },
          orderBy: { createdAt: 'asc' },
          select: {
            caseNumber: true,
            category: true,
            locationNote: true,
            description: true,
            status: true,
            createdAt: true,
          },
        }),
        tx.serviceBooking.findMany({
          where: { residentMembershipId: { in: mids } },
          orderBy: { createdAt: 'asc' },
          select: {
            bookingNumber: true,
            description: true,
            status: true,
            preferredDate: true,
            feedbackRating: true,
            feedbackComment: true,
            createdAt: true,
          },
        }),
        tx.bookingMessage.findMany({
          where: { authorId: userId },
          orderBy: { createdAt: 'asc' },
          select: { body: true, createdAt: true },
        }),
        tx.serviceProvider.findMany({
          where: { membershipId: { in: mids } },
          select: {
            businessName: true,
            contactName: true,
            coverageNote: true,
            verificationStatus: true,
            activeStatus: true,
          },
        }),
        tx.announcement.findMany({
          where: { authorId: userId },
          orderBy: { createdAt: 'asc' },
          select: { title: true, body: true, createdAt: true },
        }),
        tx.notification.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 500,
          select: { title: true, message: true, createdAt: true, readAt: true },
        }),
        tx.notificationPreference.findMany({
          where: { userId },
          select: { category: true, pushEnabled: true },
        }),
        tx.deviceToken.count({ where: { userId } }),
      ]);

      return {
        exported_at: new Date().toISOString(),
        account: {
          id: user.id,
          mobile: user.mobile,
          name: user.name,
          email: user.email,
          created_at: user.createdAt,
        },
        memberships: memberships.map((m) => ({
          society: m.society.name,
          society_code: m.society.code,
          role: m.role,
          status: m.status,
          relationship: m.relationship,
          flat: m.flat ? `${m.flat.building.name} ${m.flat.flatNumber}` : null,
          joined_at: m.createdAt,
        })),
        complaints: complaints.map((c) => ({
          complaint_number: c.complaintNumber,
          title: c.title,
          description: c.description,
          status: c.status,
          priority: c.priority,
          location_type: c.locationType,
          location_reference: c.locationReference,
          feedback_rating: c.feedbackRating,
          feedback_comment: c.feedbackComment,
          created_at: c.createdAt,
          resolved_at: c.resolvedAt,
        })),
        comments: comments.map((c) => ({
          body: c.body,
          visibility: c.visibility,
          created_at: c.createdAt,
        })),
        vehicles: vehicles.map((v) => ({
          registration_number: v.registrationNumber,
          vehicle_type: v.vehicleType,
          make_model: v.makeModel,
          colour: v.colour,
          status: v.status,
        })),
        parking_reports: parking.map((p) => ({
          report_number: p.reportNumber,
          category: p.category,
          location: p.location,
          vehicle_registration: p.vehicleRegistration,
          description: p.description,
          status: p.status,
          created_at: p.createdAt,
        })),
        neighbour_cases: neighbour.map((n) => ({
          case_number: n.caseNumber,
          category: n.category,
          location_note: n.locationNote,
          description: n.description,
          status: n.status,
          created_at: n.createdAt,
        })),
        service_bookings: bookings.map((b) => ({
          booking_number: b.bookingNumber,
          description: b.description,
          status: b.status,
          preferred_date: b.preferredDate,
          feedback_rating: b.feedbackRating,
          feedback_comment: b.feedbackComment,
          created_at: b.createdAt,
        })),
        booking_messages: messages.map((m) => ({ body: m.body, created_at: m.createdAt })),
        provider_profiles: providers.map((p) => ({
          business_name: p.businessName,
          contact_name: p.contactName,
          coverage_note: p.coverageNote,
          verification_status: p.verificationStatus,
          active_status: p.activeStatus,
        })),
        notices_posted: notices.map((n) => ({
          title: n.title,
          body: n.body,
          created_at: n.createdAt,
        })),
        notifications: notifications.map((n) => ({
          title: n.title,
          message: n.message,
          created_at: n.createdAt,
          read_at: n.readAt,
        })),
        notification_settings: prefs.map((p) => ({
          category: p.category,
          push_enabled: p.pushEnabled,
        })),
        phone_alert_devices: devices,
      };
    });
  }

  /** Irreversible. The caller has already proved who they are with a valid session and typed the confirmation word. */
  async deleteAccount(auth: AuthContext, meta: RequestMeta): Promise<{ deleted: true }> {
    const userId = auth.userId;
    if (auth.isPlatformAdmin) {
      throw new ForbiddenException({
        code: 'PLATFORM_ADMIN',
        message: 'Amigo staff accounts are removed by the platform team, not from the app.',
      });
    }
    await this.limiter.hit('account_delete:user', userId, 5, 3600);

    await this.db.system(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (this.otp.isDemo(user.mobile)) {
        throw new ForbiddenException({
          code: 'DEMO_ACCOUNT',
          message: 'The shared demo account cannot be deleted.',
        });
      }
      const memberships = await tx.membership.findMany({
        where: { userId },
        select: {
          id: true,
          societyId: true,
          role: true,
          status: true,
          society: { select: { name: true } },
        },
      });
      const mids = memberships.map((m) => m.id);

      // A society must always keep at least one office admin.
      for (const m of memberships.filter(
        (x) => x.role === 'SOCIETY_ADMIN' && x.status === 'ACTIVE',
      )) {
        const others = await tx.membership.count({
          where: {
            societyId: m.societyId,
            role: 'SOCIETY_ADMIN',
            status: 'ACTIVE',
            userId: { not: userId },
          },
        });
        if (others === 0) {
          throw new ConflictException({
            code: 'SOLE_ADMIN',
            message: `You are the only office admin of ${m.society.name}. Make someone else an admin first, or ask Amigo support.`,
          });
        }
      }
      // A provider cannot disappear from a job a resident is still relying on.
      const open = await tx.serviceBooking.count({
        where: {
          provider: { membershipId: { in: mids } },
          status: { notIn: ['CLOSED', 'CANCELLED'] },
        },
      });
      if (open > 0) {
        throw new ConflictException({
          code: 'OPEN_JOBS',
          message: `You still have ${open} job${open === 1 ? '' : 's'} that ${open === 1 ? 'is' : 'are'} not closed. Finish or hand over ${open === 1 ? 'it' : 'them'} first, or ask the society office.`,
        });
      }

      // Sessions, devices, alerts and sign-in codes.
      await tx.refreshToken.deleteMany({ where: { userId } });
      await tx.deviceToken.deleteMany({ where: { userId } });
      await tx.notificationPreference.deleteMany({ where: { userId } });
      await tx.notification.deleteMany({ where: { userId } });
      await tx.otpChallenge.deleteMany({ where: { mobile: user.mobile } });

      // Their own vehicles: free the plate and the slot.
      const vehicles = await tx.vehicle.findMany({
        where: { ownerMembershipId: { in: mids } },
        select: { id: true },
      });
      for (const v of vehicles) {
        await tx.vehicle.update({
          where: { id: v.id },
          data: {
            registrationNumber: `DELETED-${v.id}`,
            makeModel: null,
            colour: null,
            assignedSlotId: null,
            status: 'INACTIVE',
          },
        });
      }
      // Provider profile: no longer a person or a business anyone can find or assign.
      await tx.serviceProvider.updateMany({
        where: { membershipId: { in: mids } },
        data: {
          businessName: 'Deleted provider',
          contactName: 'Deleted provider',
          coverageNote: null,
          activeStatus: 'INACTIVE',
          isAvailable: false,
        },
      });
      await tx.membership.updateMany({
        where: { userId },
        data: { status: 'SUSPENDED', canHandleConfidential: false },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          mobile: `deleted-${userId}`,
          name: 'Deleted user',
          email: null,
          profileImage: null,
          status: 'DELETED',
        },
      });
      await writeAudit(tx, {
        actorId: userId,
        action: 'ACCOUNT_DELETED',
        entityType: 'user',
        entityId: userId,
        meta,
      });
    });
    return { deleted: true };
  }
}
