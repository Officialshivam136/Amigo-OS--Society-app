export interface SocietyRow {
  id: string;
  name: string;
  code: string;
  city: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  member_count: number;
  created_at: string;
}

export interface Overview {
  societies_active: number;
  societies_inactive: number;
  members_by_role: Record<string, number>;
  pending_memberships: number;
  platform_admins: number;
}

export interface SocietyDetail {
  id: string;
  name: string;
  code: string;
  address: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  timezone: string;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  counts: {
    buildings: number;
    flats: number;
    pending_memberships: number;
    members_by_role: Record<string, number>;
  };
  admins: {
    membership_id: string;
    name: string | null;
    mobile: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'PENDING' | 'REJECTED';
    can_handle_confidential: boolean;
    since: string;
  }[];
}

export interface StaffRow {
  id: string;
  name: string | null;
  mobile: string;
  is_me: boolean;
  since: string;
}

export const ROLE_LABEL: Record<string, string> = {
  RESIDENT: 'Residents',
  SOCIETY_ADMIN: 'Admins',
  MAINTENANCE_STAFF: 'Maintenance staff',
  SECURITY: 'Security',
  PROVIDER: 'Service providers',
};

/** "98765 43210" or "+91 98765 43210" -> "+919876543210", or null. */
export function toE164(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}
