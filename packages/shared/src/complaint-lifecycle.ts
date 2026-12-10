import { ComplaintStatus as S, MembershipRole } from './enums';
import type { ComplaintStatus } from './enums';

/**
 * Who may perform a transition.
 *  - ADMIN:    a SOCIETY_ADMIN of the complaint's society
 *  - ASSIGNEE: the maintenance staff member the complaint is assigned to
 *  - OWNER:    the resident who raised the complaint
 * Source: spec section 18 (transitions) + MVP plan (actors).
 */
export type TransitionActor = 'ADMIN' | 'ASSIGNEE' | 'OWNER';

export interface Transition {
  from: ComplaintStatus;
  to: ComplaintStatus;
  actors: readonly TransitionActor[];
  /** A written reason must accompany the transition. */
  requiresReason?: boolean;
}

export const COMPLAINT_TRANSITIONS: readonly Transition[] = [
  { from: S.SUBMITTED, to: S.UNDER_REVIEW, actors: ['ADMIN'] },
  { from: S.SUBMITTED, to: S.REJECTED, actors: ['ADMIN'], requiresReason: true },
  { from: S.UNDER_REVIEW, to: S.ASSIGNED, actors: ['ADMIN'] },
  { from: S.UNDER_REVIEW, to: S.ON_HOLD, actors: ['ADMIN'], requiresReason: true },
  { from: S.UNDER_REVIEW, to: S.REJECTED, actors: ['ADMIN'], requiresReason: true },
  { from: S.ASSIGNED, to: S.IN_PROGRESS, actors: ['ASSIGNEE'] },
  { from: S.ASSIGNED, to: S.ON_HOLD, actors: ['ADMIN'], requiresReason: true },
  { from: S.IN_PROGRESS, to: S.RESOLVED, actors: ['ASSIGNEE'] },
  { from: S.IN_PROGRESS, to: S.ON_HOLD, actors: ['ASSIGNEE'], requiresReason: true },
  { from: S.RESOLVED, to: S.CLOSED, actors: ['OWNER'] },
  { from: S.RESOLVED, to: S.REOPENED, actors: ['OWNER'], requiresReason: true },
  { from: S.REOPENED, to: S.UNDER_REVIEW, actors: ['ADMIN'] },
  { from: S.ON_HOLD, to: S.UNDER_REVIEW, actors: ['ADMIN'] },
];

export function findTransition(from: ComplaintStatus, to: ComplaintStatus): Transition | undefined {
  return COMPLAINT_TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export type TransitionCheck =
  | { ok: true; transition: Transition }
  | { ok: false; reason: 'INVALID_TRANSITION' | 'ACTOR_NOT_ALLOWED' | 'REASON_REQUIRED' };

export interface TransitionContext {
  role: MembershipRole;
  isOwner: boolean;
  isAssignee: boolean;
  reason?: string | null;
}

/** Pure check used by the API (authoritative) and by the web apps (display only). */
export function checkTransition(
  from: ComplaintStatus,
  to: ComplaintStatus,
  ctx: TransitionContext,
): TransitionCheck {
  const transition = findTransition(from, to);
  if (!transition) return { ok: false, reason: 'INVALID_TRANSITION' };

  const allowed = transition.actors.some((actor) => {
    if (actor === 'ADMIN') return ctx.role === MembershipRole.SOCIETY_ADMIN;
    if (actor === 'ASSIGNEE') return ctx.isAssignee;
    return ctx.isOwner; // OWNER
  });
  if (!allowed) return { ok: false, reason: 'ACTOR_NOT_ALLOWED' };

  if (transition.requiresReason && !ctx.reason?.trim()) {
    return { ok: false, reason: 'REASON_REQUIRED' };
  }
  return { ok: true, transition };
}

/** Resident-facing tabs (MVP plan). Each status appears in exactly one tab. */
export const RESIDENT_TABS = {
  OPEN: [S.SUBMITTED, S.UNDER_REVIEW, S.ASSIGNED, S.ON_HOLD, S.REOPENED],
  IN_PROGRESS: [S.IN_PROGRESS],
  RESOLVED: [S.RESOLVED],
  CLOSED: [S.CLOSED, S.REJECTED],
} as const satisfies Record<string, readonly ComplaintStatus[]>;
