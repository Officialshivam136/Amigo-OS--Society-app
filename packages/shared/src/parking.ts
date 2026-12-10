import { MembershipRole } from './enums';

// ───────────────────────── vocabulary ─────────────────────────

export const ParkingReportStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  ASSIGNED: 'ASSIGNED',
  IN_PROGRESS: 'IN_PROGRESS',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
  REJECTED: 'REJECTED',
} as const;
export type ParkingReportStatus = (typeof ParkingReportStatus)[keyof typeof ParkingReportStatus];

/** Spec section 5.11. */
export const ParkingCategory = {
  WRONG_PARKING: 'WRONG_PARKING',
  BLOCKED_PARKING: 'BLOCKED_PARKING',
  UNAUTHORIZED_PARKING: 'UNAUTHORIZED_PARKING',
  VISITOR_PARKING: 'VISITOR_PARKING',
  /** Parked where nobody may park: fire lane, gate, driveway, marked no-parking area. */
  NO_PARKING_ZONE: 'NO_PARKING_ZONE',
  /** Residents disagree over who may use a slot. */
  SLOT_DISPUTE: 'SLOT_DISPUTE',
  /** A vehicle was scratched, dented or otherwise damaged on society premises. */
  VEHICLE_DAMAGE: 'VEHICLE_DAMAGE',
  OTHER: 'OTHER',
} as const;
export type ParkingCategory = (typeof ParkingCategory)[keyof typeof ParkingCategory];

export const VehicleType = {
  CAR: 'CAR',
  TWO_WHEELER: 'TWO_WHEELER',
  BICYCLE: 'BICYCLE',
  OTHER: 'OTHER',
} as const;
export type VehicleType = (typeof VehicleType)[keyof typeof VehicleType];

export const ContactPreference = { IN_APP: 'IN_APP', PHONE_CALL: 'PHONE_CALL' } as const;
export type ContactPreference = (typeof ContactPreference)[keyof typeof ContactPreference];

export const PARKING_STATUS_LABEL: Record<ParkingReportStatus, string> = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  ASSIGNED: 'Assigned to security',
  IN_PROGRESS: 'Being investigated',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
};

export const PARKING_CATEGORY_LABEL: Record<ParkingCategory, string> = {
  WRONG_PARKING: 'Wrong parking',
  BLOCKED_PARKING: 'Blocked parking',
  UNAUTHORIZED_PARKING: 'Unauthorized parking',
  VISITOR_PARKING: 'Visitor parking issue',
  NO_PARKING_ZONE: 'Parked in a no-parking area',
  SLOT_DISPUTE: 'Dispute over a parking slot',
  VEHICLE_DAMAGE: 'Damage to a vehicle',
  OTHER: 'Other',
};

export const VEHICLE_TYPE_LABEL: Record<VehicleType, string> = {
  CAR: 'Car',
  TWO_WHEELER: 'Two-wheeler',
  BICYCLE: 'Bicycle',
  OTHER: 'Other',
};

// ───────────────────────── vehicle registration numbers ─────────────────────────

/** "mh 12-ab 1234" -> "MH12AB1234", so the same plate typed differently is one vehicle. */
export const normalizeRegistration = (raw: string): string =>
  raw.toUpperCase().replace(/[\s-]+/g, '');

/** Loose on purpose: Indian plates vary (state, BH series, old formats). Only blocks obvious junk. */
export const isPlausibleRegistration = (normalized: string): boolean =>
  /^[A-Z0-9]{4,12}$/.test(normalized) && /[A-Z]/.test(normalized) && /\d/.test(normalized);

// ───────────────────────── lifecycle ─────────────────────────

const S = ParkingReportStatus;
export type ParkingActor = 'ADMIN' | 'ASSIGNEE' | 'OWNER';

export interface ParkingTransition {
  from: ParkingReportStatus;
  to: ParkingReportStatus;
  actors: readonly ParkingActor[];
  /** Admin: why. Assignee closing out an investigation: the findings. Both live in the history. */
  requiresReason?: boolean;
}

export const PARKING_TRANSITIONS: readonly ParkingTransition[] = [
  { from: S.SUBMITTED, to: S.UNDER_REVIEW, actors: ['ADMIN'] },
  { from: S.SUBMITTED, to: S.REJECTED, actors: ['ADMIN'], requiresReason: true },
  { from: S.UNDER_REVIEW, to: S.ASSIGNED, actors: ['ADMIN'] },
  { from: S.UNDER_REVIEW, to: S.REJECTED, actors: ['ADMIN'], requiresReason: true },
  { from: S.ASSIGNED, to: S.IN_PROGRESS, actors: ['ASSIGNEE'] },
  { from: S.IN_PROGRESS, to: S.RESOLVED, actors: ['ASSIGNEE'], requiresReason: true },
  { from: S.RESOLVED, to: S.CLOSED, actors: ['ADMIN', 'OWNER'] },
  { from: S.RESOLVED, to: S.IN_PROGRESS, actors: ['ADMIN', 'OWNER'], requiresReason: true },
];

export type ParkingTransitionCheck =
  | { ok: true; transition: ParkingTransition }
  | { ok: false; reason: 'INVALID_TRANSITION' | 'ACTOR_NOT_ALLOWED' | 'REASON_REQUIRED' };

export function checkParkingTransition(
  from: ParkingReportStatus,
  to: ParkingReportStatus,
  ctx: { role: MembershipRole; isOwner: boolean; isAssignee: boolean; reason?: string | null },
): ParkingTransitionCheck {
  const transition = PARKING_TRANSITIONS.find((t) => t.from === from && t.to === to);
  if (!transition) return { ok: false, reason: 'INVALID_TRANSITION' };
  const allowed = transition.actors.some((a) =>
    a === 'ADMIN'
      ? ctx.role === MembershipRole.SOCIETY_ADMIN
      : a === 'ASSIGNEE'
        ? ctx.isAssignee
        : ctx.isOwner,
  );
  if (!allowed) return { ok: false, reason: 'ACTOR_NOT_ALLOWED' };
  if (transition.requiresReason && !ctx.reason?.trim())
    return { ok: false, reason: 'REASON_REQUIRED' };
  return { ok: true, transition };
}

/** Resident-facing tabs. */
export const PARKING_TABS = {
  OPEN: [S.SUBMITTED, S.UNDER_REVIEW, S.ASSIGNED, S.IN_PROGRESS],
  RESOLVED: [S.RESOLVED],
  CLOSED: [S.CLOSED, S.REJECTED],
} as const satisfies Record<string, readonly ParkingReportStatus[]>;

/** Who can be asked to investigate. */
export const PARKING_ASSIGNABLE_ROLES = [
  MembershipRole.SECURITY,
  MembershipRole.SOCIETY_ADMIN,
] as const;
