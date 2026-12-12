'use client';

import { useT } from './i18n';
import { NEIGHBOUR_STATUS_LABEL, type NeighbourCaseStatus } from '@amigo/shared';
import { Badge } from '@amigo/ui';
import type { ComplaintDetail } from './complaints';

// Shapes of the confidential-case API responses, shared by the resident and admin apps.

export interface NeighbourCaseListItem {
  id: string;
  case_number: string;
  category: string;
  category_label: string;
  status: NeighbourCaseStatus;
  confidentiality: 'CONFIDENTIAL' | 'ANONYMOUS';
  created_at: string;
  assignee: { membership_id?: string; name: string | null; is_me?: boolean } | null;
}

export interface NeighbourCaseDetail extends NeighbourCaseListItem {
  description: string;
  location_note: string | null;
  subject_flat: string | null;
  resolution: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  /** Only for authorised handlers, and null when the reporter chose to be anonymous. */
  reporter: { name: string | null; flat: string | null } | null;
  attachments: ComplaintDetail['attachments'];
  comments: ComplaintDetail['comments'];
  history: {
    id: string;
    from_status: NeighbourCaseStatus | null;
    to_status: NeighbourCaseStatus;
    reason: string | null;
    by: string;
    created_at: string;
  }[];
  allowed: {
    transitions: { to: NeighbourCaseStatus; label: string; requires_reason: boolean }[];
    can_assign: boolean;
    can_resolve: boolean;
    can_comment: boolean;
    can_comment_internal: boolean;
    can_add_attachments: boolean;
    can_view_access_log: boolean;
  };
}

const TONE: Partial<Record<NeighbourCaseStatus, 'ok' | 'warn' | 'bad'>> = {
  SUBMITTED: 'warn',
  AWAITING_INFO: 'warn',
  RESOLVED: 'ok',
  REJECTED: 'bad',
};

export function NeighbourStatusBadge({
  status,
  labels = NEIGHBOUR_STATUS_LABEL,
}: {
  status: NeighbourCaseStatus;
  labels?: Record<string, string>;
}) {
  const t = useT();
  return <Badge tone={TONE[status]}>{t(labels[status] ?? status)}</Badge>;
}

/** Handlers see a neutral wording: the resident-facing labels are written in the second person. */
export const NEIGHBOUR_STAFF_STATUS_LABEL: Record<NeighbourCaseStatus, string> = {
  SUBMITTED: 'New',
  UNDER_REVIEW: 'Under review',
  ASSIGNED: 'Assigned',
  IN_MEDIATION: 'In mediation',
  AWAITING_INFO: 'Waiting for reporter',
  RESOLVED: 'Resolved',
  CLOSED: 'Closed',
  REJECTED: 'Rejected',
};
