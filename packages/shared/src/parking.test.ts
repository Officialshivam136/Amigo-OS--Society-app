import { describe, expect, it } from 'vitest';
import {
  PARKING_TABS,
  PARKING_TRANSITIONS,
  ParkingReportStatus,
  checkParkingTransition,
  isPlausibleRegistration,
  normalizeRegistration,
} from './parking';
import { MembershipRole } from './enums';

const base = { isOwner: false, isAssignee: false };
const S = ParkingReportStatus;

describe('registration numbers', () => {
  it('normalizes spacing, dashes and case so one plate is one vehicle', () => {
    expect(normalizeRegistration('mh 12-ab 1234')).toBe('MH12AB1234');
    expect(normalizeRegistration(' KA01AB1234 ')).toBe('KA01AB1234');
  });
  it('accepts real-looking plates and rejects junk', () => {
    for (const ok of ['MH12AB1234', '22BH1234AA', 'DL1CAB1234'])
      expect(isPlausibleRegistration(ok)).toBe(true);
    for (const bad of ['', 'ABC', '1234', 'ABCDEFGH', 'MH12!B1234', 'X'.repeat(13)])
      expect(isPlausibleRegistration(bad)).toBe(false);
  });
});

describe('parking lifecycle', () => {
  it('only the admin reviews, rejects and assigns', () => {
    expect(
      checkParkingTransition(S.SUBMITTED, S.UNDER_REVIEW, {
        ...base,
        role: MembershipRole.SOCIETY_ADMIN,
      }).ok,
    ).toBe(true);
    expect(
      checkParkingTransition(S.SUBMITTED, S.UNDER_REVIEW, {
        ...base,
        role: MembershipRole.SECURITY,
      }).ok,
    ).toBe(false);
    expect(
      checkParkingTransition(S.SUBMITTED, S.UNDER_REVIEW, {
        ...base,
        role: MembershipRole.RESIDENT,
        isOwner: true,
      }).ok,
    ).toBe(false);
  });
  it('only the assigned person investigates, and must record findings to resolve', () => {
    const sec = { role: MembershipRole.SECURITY, isOwner: false };
    expect(checkParkingTransition(S.ASSIGNED, S.IN_PROGRESS, { ...sec, isAssignee: true }).ok).toBe(
      true,
    );
    expect(
      checkParkingTransition(S.ASSIGNED, S.IN_PROGRESS, { ...sec, isAssignee: false }),
    ).toEqual({ ok: false, reason: 'ACTOR_NOT_ALLOWED' });
    expect(checkParkingTransition(S.IN_PROGRESS, S.RESOLVED, { ...sec, isAssignee: true })).toEqual(
      { ok: false, reason: 'REASON_REQUIRED' },
    );
    expect(
      checkParkingTransition(S.IN_PROGRESS, S.RESOLVED, {
        ...sec,
        isAssignee: true,
        reason: 'Owner moved the car',
      }).ok,
    ).toBe(true);
  });
  it('admin or the reporter closes, or sends it back with a reason', () => {
    expect(
      checkParkingTransition(S.RESOLVED, S.CLOSED, { ...base, role: MembershipRole.SOCIETY_ADMIN })
        .ok,
    ).toBe(true);
    expect(
      checkParkingTransition(S.RESOLVED, S.CLOSED, {
        role: MembershipRole.RESIDENT,
        isOwner: true,
        isAssignee: false,
      }).ok,
    ).toBe(true);
    expect(
      checkParkingTransition(S.RESOLVED, S.CLOSED, {
        role: MembershipRole.SECURITY,
        isOwner: false,
        isAssignee: true,
      }).ok,
    ).toBe(false);
    expect(
      checkParkingTransition(S.RESOLVED, S.IN_PROGRESS, {
        role: MembershipRole.RESIDENT,
        isOwner: true,
        isAssignee: false,
      }),
    ).toEqual({ ok: false, reason: 'REASON_REQUIRED' });
  });
  it('closed and rejected are final; skipping steps is invalid', () => {
    for (const t of PARKING_TRANSITIONS) expect([S.CLOSED, S.REJECTED]).not.toContain(t.from);
    expect(
      checkParkingTransition(S.SUBMITTED, S.RESOLVED, {
        ...base,
        role: MembershipRole.SOCIETY_ADMIN,
      }),
    ).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });
  it('every status appears in exactly one resident tab', () => {
    const all = Object.values(PARKING_TABS).flat();
    expect([...all].sort()).toEqual(Object.values(S).sort());
  });
});
