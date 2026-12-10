/** Roles a user can hold inside one society (a Membership). Super Admin is a platform flag on User, not a membership. */
export const MembershipRole = {
  SOCIETY_ADMIN: 'SOCIETY_ADMIN',
  RESIDENT: 'RESIDENT',
  /** General maintenance staff who work assigned complaints. Added to resolve a gap in the spec. */
  MAINTENANCE_STAFF: 'MAINTENANCE_STAFF',
  SECURITY: 'SECURITY',
  PROVIDER: 'PROVIDER',
} as const;
export type MembershipRole = (typeof MembershipRole)[keyof typeof MembershipRole];

export const MembershipStatus = {
  PENDING: 'PENDING',
  ACTIVE: 'ACTIVE',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
} as const;
export type MembershipStatus = (typeof MembershipStatus)[keyof typeof MembershipStatus];

export const ComplaintStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  ASSIGNED: 'ASSIGNED',
  IN_PROGRESS: 'IN_PROGRESS',
  ON_HOLD: 'ON_HOLD',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
  REOPENED: 'REOPENED',
  REJECTED: 'REJECTED',
} as const;
export type ComplaintStatus = (typeof ComplaintStatus)[keyof typeof ComplaintStatus];

export const ComplaintPriority = { NORMAL: 'NORMAL', HIGH: 'HIGH', URGENT: 'URGENT' } as const;
export type ComplaintPriority = (typeof ComplaintPriority)[keyof typeof ComplaintPriority];

export const CommentVisibility = {
  RESIDENT_VISIBLE: 'RESIDENT_VISIBLE',
  ADMIN_INTERNAL: 'ADMIN_INTERNAL',
} as const;
export type CommentVisibility = (typeof CommentVisibility)[keyof typeof CommentVisibility];
