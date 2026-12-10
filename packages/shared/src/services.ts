// Home services: provider onboarding, bookings, quotations (spec EPIC 08, sections 5.13-5.16, 15, 16, 19).
// One row, the booking, owns the whole lifecycle from the resident's request onward (plan: requests merged into bookings).

export const BookingStatus = {
  REQUESTED: 'REQUESTED',
  ASSIGNED: 'ASSIGNED',
  ACCEPTED: 'ACCEPTED',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  CONFIRMED: 'CONFIRMED',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CLOSED: 'CLOSED',
  CANCELLED: 'CANCELLED',
  DISPUTED: 'DISPUTED',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

export const QuotationStatus = {
  SUBMITTED: 'SUBMITTED',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
} as const;
export type QuotationStatus = (typeof QuotationStatus)[keyof typeof QuotationStatus];

export const VerificationStatus = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  REJECTED: 'REJECTED',
} as const;
export type VerificationStatus = (typeof VerificationStatus)[keyof typeof VerificationStatus];

/** What the resident sees (spec 5.16). Stored states are the section 19 ones. */
export const BOOKING_STATUS_LABEL: Record<BookingStatus, string> = {
  REQUESTED: 'Requested',
  ASSIGNED: 'Provider assigned',
  ACCEPTED: 'Provider accepted',
  AWAITING_APPROVAL: 'Quotation awaiting your approval',
  CONFIRMED: 'Confirmed',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed, please confirm',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  DISPUTED: 'Problem reported',
};

/** Neutral wording for the provider and the office. */
export const BOOKING_STAFF_STATUS_LABEL: Record<BookingStatus, string> = {
  REQUESTED: 'New request',
  ASSIGNED: 'Assigned, waiting for provider',
  ACCEPTED: 'Accepted, quotation needed',
  AWAITING_APPROVAL: 'Waiting for resident approval',
  CONFIRMED: 'Approved, ready to start',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed, waiting for resident',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  DISPUTED: 'Disputed',
};

export const DEFAULT_SERVICE_CATEGORIES = [
  'Plumbing',
  'Electrical',
  'Carpentry',
  'AC servicing',
  'Cleaning',
  'Appliance repair',
  'Pest control',
] as const;

export const TIME_WINDOWS = ['08:00-10:00', '10:00-13:00', '13:00-16:00', '16:00-19:00'] as const;

export type BookingActor = 'RESIDENT' | 'PROVIDER' | 'ADMIN';

export interface BookingTransition {
  from: BookingStatus;
  to: BookingStatus;
  actors: readonly BookingActor[];
  requiresReason?: boolean;
  /** Reached through its own endpoint (it carries data, or is a side effect of another action). */
  dedicated?: boolean;
}

const S = BookingStatus;
export const BOOKING_TRANSITIONS: readonly BookingTransition[] = [
  { from: S.REQUESTED, to: S.ASSIGNED, actors: ['ADMIN'], dedicated: true },
  { from: S.ASSIGNED, to: S.ACCEPTED, actors: ['PROVIDER'], dedicated: true },
  // A rejection hands the request back to the office with the provider cleared.
  {
    from: S.ASSIGNED,
    to: S.REQUESTED,
    actors: ['PROVIDER'],
    requiresReason: true,
    dedicated: true,
  },
  { from: S.ACCEPTED, to: S.AWAITING_APPROVAL, actors: ['PROVIDER'], dedicated: true },
  // Revised price: a new quotation, and a new approval, even after work was agreed or started.
  { from: S.AWAITING_APPROVAL, to: S.AWAITING_APPROVAL, actors: ['PROVIDER'], dedicated: true },
  { from: S.CONFIRMED, to: S.AWAITING_APPROVAL, actors: ['PROVIDER'], dedicated: true },
  { from: S.IN_PROGRESS, to: S.AWAITING_APPROVAL, actors: ['PROVIDER'], dedicated: true },
  { from: S.AWAITING_APPROVAL, to: S.CONFIRMED, actors: ['RESIDENT'], dedicated: true },
  // Turning a first quotation down sends the job back for a new one. (Turning down a revision restores the earlier approval.)
  { from: S.AWAITING_APPROVAL, to: S.ACCEPTED, actors: ['RESIDENT'], dedicated: true },
  { from: S.CONFIRMED, to: S.IN_PROGRESS, actors: ['PROVIDER'] },
  { from: S.IN_PROGRESS, to: S.COMPLETED, actors: ['PROVIDER'], dedicated: true },
  { from: S.COMPLETED, to: S.CLOSED, actors: ['RESIDENT', 'ADMIN'] },
  { from: S.COMPLETED, to: S.DISPUTED, actors: ['RESIDENT'], requiresReason: true },
  // Documented dispute process: the office decides, records why, and either closes it or sends it back to the provider.
  { from: S.DISPUTED, to: S.CLOSED, actors: ['ADMIN'], requiresReason: true, dedicated: true },
  { from: S.DISPUTED, to: S.IN_PROGRESS, actors: ['ADMIN'], requiresReason: true, dedicated: true },
  // Cancelling: the resident until work starts; the office at any point before it is finished.
  ...[S.REQUESTED, S.ASSIGNED, S.ACCEPTED, S.AWAITING_APPROVAL, S.CONFIRMED].map(
    (from): BookingTransition => ({
      from,
      to: S.CANCELLED,
      actors: ['RESIDENT', 'ADMIN'],
      requiresReason: true,
    }),
  ),
  { from: S.IN_PROGRESS, to: S.CANCELLED, actors: ['ADMIN'], requiresReason: true },
];

export type BookingTransitionCheck =
  | { ok: true; transition: BookingTransition }
  | { ok: false; reason: 'INVALID_TRANSITION' | 'ACTOR_NOT_ALLOWED' | 'REASON_REQUIRED' };

export function checkBookingTransition(
  from: BookingStatus,
  to: BookingStatus,
  ctx: { actor: BookingActor | null; reason?: string | null },
): BookingTransitionCheck {
  const transition = BOOKING_TRANSITIONS.find((t) => t.from === from && t.to === to);
  if (!transition) return { ok: false, reason: 'INVALID_TRANSITION' };
  if (!ctx.actor || !transition.actors.includes(ctx.actor)) {
    return { ok: false, reason: 'ACTOR_NOT_ALLOWED' };
  }
  if (transition.requiresReason && !ctx.reason?.trim())
    return { ok: false, reason: 'REASON_REQUIRED' };
  return { ok: true, transition };
}

export const BOOKING_TABS = {
  ACTIVE: [
    S.REQUESTED,
    S.ASSIGNED,
    S.ACCEPTED,
    S.AWAITING_APPROVAL,
    S.CONFIRMED,
    S.IN_PROGRESS,
    S.DISPUTED,
  ],
  COMPLETED: [S.COMPLETED],
  PAST: [S.CLOSED, S.CANCELLED],
} as const satisfies Record<string, readonly BookingStatus[]>;

// ───────────────────────── money ─────────────────────────
// Always whole paise in integers. Never floats, so totals can never drift by a fraction.

export const MAX_AMOUNT_PAISE = 1_000_000_000; // ₹1 crore per component

export const rupeesToPaise = (rupees: number): number => Math.round(rupees * 100);

export function quotationTotalPaise(q: { labour: number; material: number; tax: number }): number {
  return q.labour + q.material + q.tax;
}

export function formatRupees(paise: number | bigint): string {
  const n = Number(paise);
  const whole = Math.trunc(n / 100);
  const frac = String(Math.abs(n % 100)).padStart(2, '0');
  return `₹${new Intl.NumberFormat('en-IN').format(whole)}${frac === '00' ? '' : `.${frac}`}`;
}

export const isValidAmountPaise = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= MAX_AMOUNT_PAISE;
