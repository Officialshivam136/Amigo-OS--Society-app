// Confidential neighbour complaints (spec EPIC 07). Deliberately separate from ordinary complaints: different
// vocabulary, different actors, different visibility. Nothing here is imported by the complaint code.

export const NeighbourCaseStatus = {
  SUBMITTED: 'SUBMITTED',
  UNDER_REVIEW: 'UNDER_REVIEW',
  ASSIGNED: 'ASSIGNED',
  IN_MEDIATION: 'IN_MEDIATION',
  AWAITING_INFO: 'AWAITING_INFO',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
  REJECTED: 'REJECTED',
} as const;
export type NeighbourCaseStatus = (typeof NeighbourCaseStatus)[keyof typeof NeighbourCaseStatus];

/** Spec section 5.12. */
export const NeighbourCategory = {
  NOISE: 'NOISE',
  GARBAGE: 'GARBAGE',
  PET: 'PET',
  WATER_LEAKAGE: 'WATER_LEAKAGE',
  COMMON_AREA_MISUSE: 'COMMON_AREA_MISUSE',
  OTHER: 'OTHER',
} as const;
export type NeighbourCategory = (typeof NeighbourCategory)[keyof typeof NeighbourCategory];

/**
 * CONFIDENTIAL: the people handling the case know who raised it; the neighbour is never told.
 * ANONYMOUS: nobody, including handlers, is shown who raised it. Replies still reach the reporter.
 */
export const Confidentiality = { CONFIDENTIAL: 'CONFIDENTIAL', ANONYMOUS: 'ANONYMOUS' } as const;
export type Confidentiality = (typeof Confidentiality)[keyof typeof Confidentiality];

export const NEIGHBOUR_STATUS_LABEL: Record<NeighbourCaseStatus, string> = {
  SUBMITTED: 'Received',
  UNDER_REVIEW: 'Being reviewed',
  ASSIGNED: 'Assigned to a case handler',
  IN_MEDIATION: 'In progress',
  AWAITING_INFO: 'Waiting for more information from you',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Not taken forward',
};

export const NEIGHBOUR_CATEGORY_LABEL: Record<NeighbourCategory, string> = {
  NOISE: 'Noise',
  GARBAGE: 'Garbage',
  PET: 'Pet-related concern',
  WATER_LEAKAGE: 'Water leakage',
  COMMON_AREA_MISUSE: 'Common-area misuse',
  OTHER: 'Other',
};

/** Who can make a change. HANDLER = an authorised case handler who can see the case; MEDIATOR = the one it is assigned to. */
export type NeighbourActor = 'HANDLER' | 'MEDIATOR' | 'REPORTER';

const S = NeighbourCaseStatus;
export interface NeighbourTransition {
  from: NeighbourCaseStatus;
  to: NeighbourCaseStatus;
  actors: readonly NeighbourActor[];
  requiresReason?: boolean;
}

export const NEIGHBOUR_TRANSITIONS: readonly NeighbourTransition[] = [
  { from: S.SUBMITTED, to: S.UNDER_REVIEW, actors: ['HANDLER'] },
  { from: S.SUBMITTED, to: S.REJECTED, actors: ['HANDLER'], requiresReason: true },
  { from: S.UNDER_REVIEW, to: S.ASSIGNED, actors: ['HANDLER'] },
  { from: S.UNDER_REVIEW, to: S.REJECTED, actors: ['HANDLER'], requiresReason: true },
  { from: S.ASSIGNED, to: S.IN_MEDIATION, actors: ['MEDIATOR'] },
  { from: S.IN_MEDIATION, to: S.AWAITING_INFO, actors: ['MEDIATOR'] },
  { from: S.AWAITING_INFO, to: S.IN_MEDIATION, actors: ['MEDIATOR', 'REPORTER'] },
  // Recording the resolution has its own endpoint because the outcome text is mandatory.
  { from: S.IN_MEDIATION, to: S.RESOLVED, actors: ['MEDIATOR'], requiresReason: true },
  { from: S.RESOLVED, to: S.CLOSED, actors: ['MEDIATOR', 'REPORTER'] },
  { from: S.RESOLVED, to: S.IN_MEDIATION, actors: ['REPORTER'], requiresReason: true },
];

export type NeighbourTransitionCheck =
  | { ok: true; transition: NeighbourTransition }
  | { ok: false; reason: 'INVALID_TRANSITION' | 'ACTOR_NOT_ALLOWED' | 'REASON_REQUIRED' };

export function checkNeighbourTransition(
  from: NeighbourCaseStatus,
  to: NeighbourCaseStatus,
  ctx: { isHandler: boolean; isMediator: boolean; isReporter: boolean; reason?: string | null },
): NeighbourTransitionCheck {
  const transition = NEIGHBOUR_TRANSITIONS.find((t) => t.from === from && t.to === to);
  if (!transition) return { ok: false, reason: 'INVALID_TRANSITION' };
  const allowed = transition.actors.some((a) =>
    a === 'HANDLER' ? ctx.isHandler : a === 'MEDIATOR' ? ctx.isMediator : ctx.isReporter,
  );
  if (!allowed) return { ok: false, reason: 'ACTOR_NOT_ALLOWED' };
  if (transition.requiresReason && !ctx.reason?.trim())
    return { ok: false, reason: 'REASON_REQUIRED' };
  return { ok: true, transition };
}

export const NEIGHBOUR_TABS = {
  OPEN: [S.SUBMITTED, S.UNDER_REVIEW, S.ASSIGNED, S.IN_MEDIATION, S.AWAITING_INFO],
  RESOLVED: [S.RESOLVED],
  CLOSED: [S.CLOSED, S.REJECTED],
} as const satisfies Record<string, readonly NeighbourCaseStatus[]>;

/** Shown to the resident before they submit. Plain words: what "confidential" means here and what it does not. */
export const CONFIDENTIALITY_EXPLAINER = {
  CONFIDENTIAL: [
    'Only the society’s authorised case handlers can read your complaint and see your name and flat.',
    'Your neighbour is never told who complained.',
    'Security staff, other committee members and other residents cannot see it.',
  ],
  ANONYMOUS: [
    'Nobody, including the case handlers, is shown your name or flat.',
    'You can still receive replies and answer questions here.',
    'Details you write (for example “the flat above mine”) may still point to you.',
    'It is harder to look into a complaint without being able to ask who raised it.',
  ],
} as const;
