import type { ComplaintPriority, ComplaintStatus } from './enums';

export const COMPLAINT_STATUS_LABEL: Record<ComplaintStatus, string> = {
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  ASSIGNED: 'Assigned',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REOPENED: 'Reopened',
  REJECTED: 'Rejected',
};

export const COMPLAINT_PRIORITY_LABEL: Record<ComplaintPriority, string> = {
  NORMAL: 'Normal',
  HIGH: 'High',
  URGENT: 'Urgent',
};

/** Shown whenever a resident marks something urgent. Amigo OS routes the report; it is not an emergency service. */
export const EMERGENCY_NOTICE =
  'Amigo OS is not an emergency service. If anyone is in danger (fire, gas leak, medical emergency, crime), call 112 now. ' +
  'Marking a request Urgent alerts your society office, who will respond as quickly as they can.';
