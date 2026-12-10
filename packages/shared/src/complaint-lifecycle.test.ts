import { describe, expect, it } from 'vitest';
import {
  COMPLAINT_TRANSITIONS,
  RESIDENT_TABS,
  checkTransition,
  ComplaintStatus,
  MembershipRole,
} from './index';

const admin = { role: MembershipRole.SOCIETY_ADMIN, isOwner: false, isAssignee: false };
const resident = { role: MembershipRole.RESIDENT, isOwner: true, isAssignee: false };
const staff = { role: MembershipRole.MAINTENANCE_STAFF, isOwner: false, isAssignee: true };

describe('complaint lifecycle', () => {
  it('has exactly the 13 transitions from spec section 18', () => {
    expect(COMPLAINT_TRANSITIONS).toHaveLength(13);
  });

  it('allows admin to start review', () => {
    expect(checkTransition('SUBMITTED', 'UNDER_REVIEW', admin).ok).toBe(true);
  });

  it('rejects skipping states', () => {
    const r = checkTransition('SUBMITTED', 'RESOLVED', admin);
    expect(r).toEqual({ ok: false, reason: 'INVALID_TRANSITION' });
  });

  it('stops a resident from moving a complaint to ASSIGNED', () => {
    const r = checkTransition('UNDER_REVIEW', 'ASSIGNED', resident);
    expect(r).toEqual({ ok: false, reason: 'ACTOR_NOT_ALLOWED' });
  });

  it('only the assignee can resolve', () => {
    expect(checkTransition('IN_PROGRESS', 'RESOLVED', staff).ok).toBe(true);
    expect(checkTransition('IN_PROGRESS', 'RESOLVED', admin)).toEqual({
      ok: false,
      reason: 'ACTOR_NOT_ALLOWED',
    });
  });

  it('only the owning resident can close or reopen', () => {
    expect(checkTransition('RESOLVED', 'CLOSED', resident).ok).toBe(true);
    expect(checkTransition('RESOLVED', 'CLOSED', admin).ok).toBe(false);
    expect(
      checkTransition('RESOLVED', 'REOPENED', { ...resident, reason: 'Still leaking' }).ok,
    ).toBe(true);
  });

  it('requires a reason for rejection, hold and reopen', () => {
    expect(checkTransition('SUBMITTED', 'REJECTED', admin)).toEqual({
      ok: false,
      reason: 'REASON_REQUIRED',
    });
    expect(checkTransition('SUBMITTED', 'REJECTED', { ...admin, reason: '  ' }).ok).toBe(false);
    expect(checkTransition('SUBMITTED', 'REJECTED', { ...admin, reason: 'Duplicate' }).ok).toBe(
      true,
    );
  });

  it('has no way out of CLOSED or REJECTED', () => {
    const out = COMPLAINT_TRANSITIONS.filter((t) => t.from === 'CLOSED' || t.from === 'REJECTED');
    expect(out).toHaveLength(0);
  });

  it('places every status in exactly one resident tab', () => {
    const shown = Object.values(RESIDENT_TABS).flat();
    expect(new Set(shown).size).toBe(shown.length);
    expect([...shown].sort()).toEqual(Object.values(ComplaintStatus).sort());
  });
});
