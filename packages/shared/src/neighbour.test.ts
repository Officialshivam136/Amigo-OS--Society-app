import { describe, expect, it } from 'vitest';
import {
  NEIGHBOUR_TRANSITIONS,
  NeighbourCaseStatus as S,
  checkNeighbourTransition,
} from './neighbour';

const none = { isHandler: false, isMediator: false, isReporter: false };

describe('neighbour case lifecycle', () => {
  it('only handlers triage and reject', () => {
    expect(
      checkNeighbourTransition(S.SUBMITTED, S.UNDER_REVIEW, { ...none, isHandler: true }).ok,
    ).toBe(true);
    for (const who of ['isReporter', 'isMediator'] as const) {
      const r = checkNeighbourTransition(S.SUBMITTED, S.UNDER_REVIEW, { ...none, [who]: true });
      expect(r).toEqual({ ok: false, reason: 'ACTOR_NOT_ALLOWED' });
    }
    expect(checkNeighbourTransition(S.SUBMITTED, S.REJECTED, { ...none, isHandler: true }).ok).toBe(
      false,
    ); // reason needed
    expect(
      checkNeighbourTransition(S.SUBMITTED, S.REJECTED, {
        ...none,
        isHandler: true,
        reason: 'not a neighbour matter',
      }).ok,
    ).toBe(true);
  });

  it('only the mediator works the case; the reporter may answer an information request', () => {
    expect(
      checkNeighbourTransition(S.ASSIGNED, S.IN_MEDIATION, { ...none, isMediator: true }).ok,
    ).toBe(true);
    expect(
      checkNeighbourTransition(S.ASSIGNED, S.IN_MEDIATION, { ...none, isHandler: true }).ok,
    ).toBe(false);
    expect(
      checkNeighbourTransition(S.IN_MEDIATION, S.AWAITING_INFO, { ...none, isReporter: true }).ok,
    ).toBe(false);
    expect(
      checkNeighbourTransition(S.AWAITING_INFO, S.IN_MEDIATION, { ...none, isReporter: true }).ok,
    ).toBe(true);
  });

  it('resolving needs the outcome; the reporter can close or send it back with a reason', () => {
    expect(
      checkNeighbourTransition(S.IN_MEDIATION, S.RESOLVED, { ...none, isMediator: true }).ok,
    ).toBe(false);
    expect(
      checkNeighbourTransition(S.IN_MEDIATION, S.RESOLVED, {
        ...none,
        isMediator: true,
        reason: 'agreed quiet hours',
      }).ok,
    ).toBe(true);
    expect(checkNeighbourTransition(S.RESOLVED, S.CLOSED, { ...none, isReporter: true }).ok).toBe(
      true,
    );
    expect(
      checkNeighbourTransition(S.RESOLVED, S.IN_MEDIATION, { ...none, isReporter: true }).ok,
    ).toBe(false);
    expect(
      checkNeighbourTransition(S.RESOLVED, S.IN_MEDIATION, {
        ...none,
        isReporter: true,
        reason: 'still happening',
      }).ok,
    ).toBe(true);
  });

  it('has no way out of the final states and no skipping', () => {
    const everyone = { isHandler: true, isMediator: true, isReporter: true, reason: 'x' };
    for (const from of [S.CLOSED, S.REJECTED]) {
      expect(NEIGHBOUR_TRANSITIONS.some((t) => t.from === from)).toBe(false);
    }
    expect(checkNeighbourTransition(S.SUBMITTED, S.RESOLVED, everyone).ok).toBe(false);
    expect(checkNeighbourTransition(S.UNDER_REVIEW, S.IN_MEDIATION, everyone).ok).toBe(false);
  });
});
