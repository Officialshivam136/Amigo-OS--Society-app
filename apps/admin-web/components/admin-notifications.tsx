'use client';

import { useRouter } from 'next/navigation';
import { NotificationsList } from '@amigo/web-core/complaints';
import { PhoneAlerts } from '@amigo/web-core/push';
import { useAdmin } from './admin-shell';

export function AdminNotifications() {
  const router = useRouter();
  const { societyId } = useAdmin();
  return (
    <div className="stack">
      <h1>Alerts</h1>
      <PhoneAlerts about="complaints, reports and bookings you handle" />
      <NotificationsList
        societyId={societyId}
        navigate={(href) => router.push(href)}
        hrefFor={(n) =>
          !n.reference_id
            ? null
            : n.reference_type === 'Complaint'
              ? `/complaints/${n.reference_id}`
              : n.reference_type === 'ParkingReport'
                ? `/parking/${n.reference_id}`
                : n.reference_type === 'NeighbourCase'
                  ? `/neighbour/${n.reference_id}`
                  : n.reference_type === 'ServiceBooking'
                    ? `/services/bookings/${n.reference_id}`
                    : null
        }
      />
    </div>
  );
}
