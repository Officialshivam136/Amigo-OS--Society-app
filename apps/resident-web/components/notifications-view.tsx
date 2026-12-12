'use client';

import { useRouter } from 'next/navigation';
import { Notice, Spinner } from '@amigo/ui';
import { NotificationsList, useActiveMembership } from '@amigo/web-core/complaints';
import { useT } from '@amigo/web-core/i18n';

export function NotificationsView() {
  const t = useT();
  const router = useRouter();
  const { me, societyId } = useActiveMembership(['RESIDENT']);
  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  return (
    <div className="page stack">
      <h1>{t('Alerts')}</h1>
      {societyId ? (
        <NotificationsList
          societyId={societyId}
          navigate={(href) => router.push(href)}
          hrefFor={(n) =>
            !n.reference_id
              ? null
              : n.reference_type === 'Complaint'
                ? `/requests/${n.reference_id}`
                : n.reference_type === 'ParkingReport'
                  ? `/parking/${n.reference_id}`
                  : n.reference_type === 'NeighbourCase'
                    ? `/neighbour/${n.reference_id}`
                    : n.reference_type === 'ServiceBooking'
                      ? `/services/${n.reference_id}`
                      : n.reference_type === 'Announcement'
                        ? `/notices/${n.reference_id}`
                        : null
          }
        />
      ) : (
        <Notice tone="info">{t('You will see updates about your requests here.')}</Notice>
      )}
    </div>
  );
}
