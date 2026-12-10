import { describe, expect, it } from 'vitest';
import {
  BOOKING_TRANSITIONS,
  BookingStatus as S,
  checkBookingTransition,
  formatRupees,
  isValidAmountPaise,
  quotationTotalPaise,
  rupeesToPaise,
} from './services';

const c = (from: S, to: S, actor: 'RESIDENT' | 'PROVIDER' | 'ADMIN' | null, reason?: string) =>
  checkBookingTransition(from, to, { actor, reason });

describe('booking lifecycle', () => {
  it('only the office assigns; only the provider accepts', () => {
    expect(c(S.REQUESTED, S.ASSIGNED, 'ADMIN').ok).toBe(true);
    expect(c(S.REQUESTED, S.ASSIGNED, 'RESIDENT').ok).toBe(false);
    expect(c(S.ASSIGNED, S.ACCEPTED, 'PROVIDER').ok).toBe(true);
    expect(c(S.ASSIGNED, S.ACCEPTED, 'ADMIN').ok).toBe(false);
  });

  it('a provider rejection needs a reason and returns the request to the office', () => {
    expect(c(S.ASSIGNED, S.REQUESTED, 'PROVIDER')).toEqual({
      ok: false,
      reason: 'REASON_REQUIRED',
    });
    expect(c(S.ASSIGNED, S.REQUESTED, 'PROVIDER', 'Not available that week').ok).toBe(true);
  });

  it('work cannot start before the resident approves the quotation', () => {
    expect(c(S.ACCEPTED, S.IN_PROGRESS, 'PROVIDER')).toEqual({
      ok: false,
      reason: 'INVALID_TRANSITION',
    });
    expect(c(S.AWAITING_APPROVAL, S.IN_PROGRESS, 'PROVIDER').ok).toBe(false);
    expect(c(S.AWAITING_APPROVAL, S.CONFIRMED, 'RESIDENT').ok).toBe(true);
    expect(c(S.AWAITING_APPROVAL, S.CONFIRMED, 'PROVIDER').ok).toBe(false);
    expect(c(S.AWAITING_APPROVAL, S.CONFIRMED, 'ADMIN').ok).toBe(false); // the office cannot approve for the resident
    expect(c(S.CONFIRMED, S.IN_PROGRESS, 'PROVIDER').ok).toBe(true);
    expect(c(S.AWAITING_APPROVAL, S.ACCEPTED, 'RESIDENT').ok).toBe(true); // turning a quotation down
    expect(c(S.AWAITING_APPROVAL, S.ACCEPTED, 'PROVIDER').ok).toBe(false);
  });

  it('a revised price goes back for approval, even mid-job', () => {
    for (const from of [S.AWAITING_APPROVAL, S.CONFIRMED, S.IN_PROGRESS]) {
      expect(c(from, S.AWAITING_APPROVAL, 'PROVIDER').ok).toBe(true);
    }
    expect(c(S.CLOSED, S.AWAITING_APPROVAL, 'PROVIDER').ok).toBe(false);
  });

  it('completion, confirmation and dispute', () => {
    expect(c(S.IN_PROGRESS, S.COMPLETED, 'PROVIDER').ok).toBe(true);
    expect(c(S.IN_PROGRESS, S.COMPLETED, 'RESIDENT').ok).toBe(false);
    expect(c(S.COMPLETED, S.CLOSED, 'RESIDENT').ok).toBe(true);
    expect(c(S.COMPLETED, S.CLOSED, 'PROVIDER').ok).toBe(false);
    expect(c(S.COMPLETED, S.DISPUTED, 'RESIDENT')).toEqual({
      ok: false,
      reason: 'REASON_REQUIRED',
    });
    expect(c(S.COMPLETED, S.DISPUTED, 'RESIDENT', 'Tap still leaks').ok).toBe(true);
    expect(c(S.DISPUTED, S.CLOSED, 'ADMIN', 'Refund agreed').ok).toBe(true);
    expect(c(S.DISPUTED, S.CLOSED, 'RESIDENT', 'x').ok).toBe(false);
    expect(c(S.DISPUTED, S.IN_PROGRESS, 'ADMIN', 'Redo the work').ok).toBe(true);
  });

  it('cancelling needs a reason; the resident stops once work starts; the provider never cancels', () => {
    for (const from of [S.REQUESTED, S.ASSIGNED, S.ACCEPTED, S.AWAITING_APPROVAL, S.CONFIRMED]) {
      expect(c(from, S.CANCELLED, 'RESIDENT')).toEqual({ ok: false, reason: 'REASON_REQUIRED' });
      expect(c(from, S.CANCELLED, 'RESIDENT', 'Changed my mind').ok).toBe(true);
      expect(c(from, S.CANCELLED, 'ADMIN', 'x').ok).toBe(true);
      expect(c(from, S.CANCELLED, 'PROVIDER', 'x').ok).toBe(false);
    }
    expect(c(S.IN_PROGRESS, S.CANCELLED, 'RESIDENT', 'x').ok).toBe(false);
    expect(c(S.IN_PROGRESS, S.CANCELLED, 'ADMIN', 'x').ok).toBe(true);
    for (const done of [S.COMPLETED, S.CLOSED, S.CANCELLED]) {
      expect(c(done, S.CANCELLED, 'ADMIN', 'x').ok).toBe(false);
    }
  });

  it('has no way out of the final states', () => {
    for (const from of [S.CLOSED, S.CANCELLED]) {
      expect(BOOKING_TRANSITIONS.some((t) => t.from === from)).toBe(false);
    }
  });
});

describe('money', () => {
  it('works in whole paise', () => {
    expect(rupeesToPaise(1499.5)).toBe(149950);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30); // no float drift
    expect(quotationTotalPaise({ labour: 50000, material: 12550, tax: 11259 })).toBe(73809);
    expect(formatRupees(73809)).toBe('₹738.09');
    expect(formatRupees(150000)).toBe('₹1,500');
    expect(formatRupees(12345678900)).toBe('₹12,34,56,789');
  });
  it('validates amounts', () => {
    expect(isValidAmountPaise(0)).toBe(true);
    expect(isValidAmountPaise(100)).toBe(true);
    for (const bad of [-1, 1.5, NaN, Infinity, '100', null, 2_000_000_000]) {
      expect(isValidAmountPaise(bad)).toBe(false);
    }
  });
});
