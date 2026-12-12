'use client';

import { useT } from './i18n';
import { PARKING_STATUS_LABEL, type ParkingReportStatus } from '@amigo/shared';
import { Badge } from '@amigo/ui';
import type { ComplaintDetail } from './complaints';

// Shapes of the parking API responses, shared by the resident and admin apps.

export interface VehicleItem {
  id: string;
  registration_number: string;
  vehicle_type: 'CAR' | 'TWO_WHEELER' | 'BICYCLE' | 'OTHER';
  make_model: string | null;
  colour: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  flat: string | null;
  /** Staff only. */
  flat_id?: string | null;
  slot: { id: string; label: string } | null;
  owner?: { membership_id: string; name: string | null };
}

export interface SlotItem {
  id: string;
  slot_number: string;
  label: string;
  building: { id: string; name: string };
  status: 'ACTIVE' | 'INACTIVE';
  flat: { id: string; label: string } | null;
  vehicle: { id: string; registration_number: string; vehicle_type: string } | null;
}

export interface ParkingReportListItem {
  id: string;
  report_number: string;
  category: string;
  category_label: string;
  location: string;
  vehicle_registration: string | null;
  status: ParkingReportStatus;
  created_at: string;
  reporter?: { flat: string | null; name?: string | null; mobile?: string } | null;
  assignee?: { membership_id?: string; name: string | null } | null;
}

export interface ParkingReportDetail extends ParkingReportListItem {
  description: string;
  contact_preference: 'IN_APP' | 'PHONE_CALL';
  findings: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  vehicle_details: {
    id: string;
    registration_number: string;
    vehicle_type: string;
    flat: string | null;
    slot: string | null;
    owner_name?: string | null;
  } | null;
  attachments: ComplaintDetail['attachments'];
  comments: ComplaintDetail['comments'];
  history: {
    id: string;
    from_status: ParkingReportStatus | null;
    to_status: ParkingReportStatus;
    reason: string | null;
    by: string;
    created_at: string;
  }[];
  allowed: {
    transitions: { to: ParkingReportStatus; label: string; requires_reason: boolean }[];
    can_assign: boolean;
    can_comment: boolean;
    can_comment_internal: boolean;
    can_add_attachments: boolean;
  };
}

const TONE: Partial<Record<ParkingReportStatus, 'ok' | 'warn' | 'bad'>> = {
  SUBMITTED: 'warn',
  RESOLVED: 'ok',
  REJECTED: 'bad',
};

export function ParkingStatusBadge({ status }: { status: ParkingReportStatus }) {
  const t = useT();
  return <Badge tone={TONE[status]}>{t(PARKING_STATUS_LABEL[status])}</Badge>;
}

export const PARKING_STATUS_LABELS: Record<string, string> = PARKING_STATUS_LABEL;
