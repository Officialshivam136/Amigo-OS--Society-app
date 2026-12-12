'use client';

import { useRouter } from 'next/navigation';
import { Notice, Spinner } from '@amigo/ui';
import { NotificationsList, useActiveMembership } from '@amigo/web-core/complaints';
import { PhoneAlerts } from '@amigo/web-core/push';
import { useT } from '@amigo/web-core/i18n';

export function NotificationsView() {
  const t = useT();
  const router = useRouter();
  const { me, societyId } = useActiveMembership(['PROVIDER']);
  if (me.loading)
    return (
      <div className="page">
        <Spinner />
      </div>
    );
  return (
    <div className="page stack">
      <h1>{t('Alerts')}</h1>
      {societyId ? <PhoneAlerts about="your jobs" /> : null}
      {societyId ? (
        <NotificationsList
          societyId={societyId}
          navigate={(href) => router.push(href)}
          hrefFor={(n) =>
            n.reference_type === 'ServiceBooking' && n.reference_id
              ? `/jobs/${n.reference_id}`
              : null
          }
        />
      ) : (
        <Notice tone="info">{t('You will see new jobs and updates here.')}</Notice>
      )}
    </div>
  );
}
