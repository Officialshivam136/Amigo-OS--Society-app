import type { ComplaintPriority } from './enums';

export interface SlaTarget {
  /** Minutes until the first response is expected. */
  responseMinutes: number;
  /** Minutes until the complaint should be resolved. */
  resolutionMinutes: number;
}
export type SlaPolicy = Record<ComplaintPriority, SlaTarget>;

/**
 * Starting targets from spec section 20. These are proposed operating targets, not service commitments;
 * each society can override them (and must set its own service hours and emergency rules).
 */
export const DEFAULT_SLA: SlaPolicy = {
  NORMAL: { responseMinutes: 24 * 60, resolutionMinutes: 72 * 60 },
  HIGH: { responseMinutes: 4 * 60, resolutionMinutes: 24 * 60 },
  URGENT: { responseMinutes: 30, resolutionMinutes: 4 * 60 },
};

const PRIORITIES = ['NORMAL', 'HIGH', 'URGENT'] as const;
const isPositiveInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0;

/** Merges a society's stored override onto the defaults. Anything malformed falls back to the default. */
export function resolveSla(custom?: unknown): SlaPolicy {
  const out: SlaPolicy = JSON.parse(JSON.stringify(DEFAULT_SLA));
  if (!custom || typeof custom !== 'object') return out;
  for (const p of PRIORITIES) {
    const t = (custom as Record<string, unknown>)[p] as Partial<SlaTarget> | undefined;
    if (t && isPositiveInt(t.responseMinutes) && isPositiveInt(t.resolutionMinutes)) {
      out[p] = { responseMinutes: t.responseMinutes, resolutionMinutes: t.resolutionMinutes };
    }
  }
  return out;
}

export function validateSlaOverride(custom: unknown): string | null {
  if (!custom || typeof custom !== 'object') return 'sla must be an object';
  for (const p of PRIORITIES) {
    const t = (custom as Record<string, unknown>)[p] as Partial<SlaTarget> | undefined;
    if (!t) return `sla.${p} is required`;
    if (!isPositiveInt(t.responseMinutes) || !isPositiveInt(t.resolutionMinutes)) {
      return `sla.${p} needs whole-number responseMinutes and resolutionMinutes above 0`;
    }
    if (t.responseMinutes > t.resolutionMinutes)
      return `sla.${p}: response time cannot exceed resolution time`;
    if (t.resolutionMinutes > 60 * 24 * 30)
      return `sla.${p}: resolution target cannot exceed 30 days`;
  }
  return null;
}

export const resolutionDueAt = (from: Date, priority: ComplaintPriority, policy: SlaPolicy): Date =>
  new Date(from.getTime() + policy[priority].resolutionMinutes * 60_000);
