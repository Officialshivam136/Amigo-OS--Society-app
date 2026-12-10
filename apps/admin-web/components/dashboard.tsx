'use client';

import Link from 'next/link';
import { Icon, Notice, Spinner, type IconName } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import { ActivityRow, type ActivityItem } from './activity-feed';
import { TrendChart, duration, type TrendPoint } from './charts';
import { useAdmin } from './admin-shell';

interface Stats {
  open: number;
  unassigned: number;
  overdue: number;
  awaiting_resident_confirmation: number;
  closed: number;
  average_rating: number | null;
  rating_count: number;
}

interface ParkingStats {
  open: number;
  unassigned: number;
  open_by_category?: Record<string, number>;
}

interface MonthComplaints {
  totals: { raised: number; resolved: number };
  resolution: { average_hours: number | null; within_target_percent: number | null };
  trend: { bucket: string; points: TrendPoint[] };
}
interface MonthServices {
  totals: { active_now: number; pending_approvals: number; completed: number };
}

interface Dashboard {
  buildings: number;
  total_flats: number;
  registered_residents: number;
  pending_memberships: number;
}

/** Counts the first page of a list; `more` when there are further pages. */
async function countOf(path: string, societyId: string) {
  const p = await api.page<unknown>(path, societyId);
  return { n: p.items.length, more: !!p.nextCursor };
}
type Count = Awaited<ReturnType<typeof countOf>>;
const show = (c: Count) => (c.more ? `${c.n}+` : String(c.n));

export function DashboardView() {
  const { societyId, societyName, user } = useAdmin();
  const d = useApi(() => api.get<Dashboard>('/admin/dashboard', societyId), [societyId]);
  const stats = useApi(() => api.get<Stats>('/admin/complaint-stats', societyId), [societyId]);
  const parking = useApi(
    () => api.get<ParkingStats>('/admin/parking-stats', societyId),
    [societyId],
  );
  const services = useApi(async () => {
    const [unassigned, disputed] = await Promise.all([
      countOf('/service-bookings?unassigned=true&limit=50', societyId),
      countOf('/service-bookings?status=DISPUTED&limit=50', societyId),
    ]);
    return { unassigned, disputed };
  }, [societyId]);
  // Only private-case handlers may see the queue; everyone else gets null here.
  const privateCases = useApi(async () => {
    const access = await api.get<{ is_handler: boolean }>(
      '/neighbour-complaints/access',
      societyId,
    );
    if (!access.is_handler) return null;
    return countOf('/neighbour-complaints?unassigned=true&limit=50', societyId);
  }, [societyId]);

  // The last 30 days at a glance; the Reports page has the detail.
  const month = useApi(async () => {
    const [c, s] = await Promise.all([
      api.get<MonthComplaints>('/admin/reports/complaints', societyId),
      api.get<MonthServices>('/admin/reports/providers', societyId),
    ]);
    return { c, s };
  }, [societyId]);

  const latest = useApi(
    () => api.get<ActivityItem[]>('/admin/activity?limit=8', societyId),
    [societyId],
  );

  if (d.loading) return <Spinner />;
  if (d.error) return <Notice tone="error">{d.error.message}</Notice>;
  const x = d.data!;
  const setupDone = x.buildings > 0 && x.total_flats > 0;
  const firstName = user.name?.split(' ')[0];

  const todo: { icon: IconName; text: string; href: string; tone?: 'bad' }[] = [];
  if (x.pending_memberships > 0)
    todo.push({
      icon: 'userPlus',
      text: `${x.pending_memberships} ${x.pending_memberships === 1 ? 'person is' : 'people are'} waiting to join`,
      href: '/members',
    });
  if (stats.data?.unassigned)
    todo.push({
      icon: 'requests',
      text: `${stats.data.unassigned} new ${stats.data.unassigned === 1 ? 'complaint' : 'complaints'} to review and assign`,
      href: '/complaints',
    });
  if (stats.data?.overdue)
    todo.push({
      icon: 'clock',
      text: `${stats.data.overdue} ${stats.data.overdue === 1 ? 'complaint is' : 'complaints are'} past the target time`,
      href: '/complaints',
      tone: 'bad',
    });
  if (parking.data?.unassigned)
    todo.push({
      icon: 'car',
      text: `${parking.data.unassigned} parking ${parking.data.unassigned === 1 ? 'report' : 'reports'} to assign`,
      href: '/parking',
    });
  const kinds = parking.data?.open_by_category ?? {};
  const disputes = (kinds.SLOT_DISPUTE ?? 0) + (kinds.VEHICLE_DAMAGE ?? 0);
  if (disputes)
    todo.push({
      icon: 'car',
      text: `${disputes} open parking ${disputes === 1 ? 'dispute' : 'disputes'} (slots or vehicle damage)`,
      href: '/parking',
      tone: 'bad',
    });
  if (kinds.NO_PARKING_ZONE)
    todo.push({
      icon: 'parkingSign',
      text: `${kinds.NO_PARKING_ZONE} ${kinds.NO_PARKING_ZONE === 1 ? 'vehicle' : 'vehicles'} reported in a no-parking area`,
      href: '/parking',
    });
  if (services.data?.unassigned.n)
    todo.push({
      icon: 'wrench',
      text: `${show(services.data.unassigned)} service ${services.data.unassigned.n === 1 ? 'booking needs' : 'bookings need'} a provider`,
      href: '/services',
    });
  if (services.data?.disputed.n)
    todo.push({
      icon: 'wrench',
      text: `${show(services.data.disputed)} disputed service ${services.data.disputed.n === 1 ? 'booking' : 'bookings'}`,
      href: '/services',
      tone: 'bad',
    });
  if (privateCases.data?.n)
    todo.push({
      icon: 'shield',
      text: `${show(privateCases.data)} private ${privateCases.data.n === 1 ? 'case has' : 'cases have'} no handler yet`,
      href: '/neighbour',
    });
  const pendingProviders = month.data?.s.totals.pending_approvals ?? 0;
  if (pendingProviders)
    todo.push({
      icon: 'wrench',
      text: `${pendingProviders} service ${pendingProviders === 1 ? 'provider is' : 'providers are'} waiting for approval`,
      href: '/services/providers',
    });
  const stillLoading = stats.loading || parking.loading || services.loading;

  return (
    <div className="stack dash">
      <div className="dash-head">
        <div>
          <h1>{firstName ? `Hello, ${firstName}` : societyName}</h1>
          <p className="muted">
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
            })}
            {firstName ? `, ${societyName}` : ''}
          </p>
        </div>
      </div>

      {!setupDone && (
        <Notice tone="info">
          Start by adding your <Link href="/structure">buildings and flats</Link>, then invite
          residents.
        </Notice>
      )}

      <section className="panel" aria-labelledby="todo">
        <div className="panel-head">
          <h2 id="todo">Needs your action</h2>
          {stillLoading && <Spinner />}
        </div>
        {todo.length === 0 && !stillLoading ? (
          <p className="all-clear">
            <Icon name="check" size={20} /> All caught up. Nothing is waiting for you.
          </p>
        ) : (
          <ul className="todo">
            {todo.map((t) => (
              <li key={t.text}>
                <Link href={t.href} className={t.tone === 'bad' ? 'bad' : undefined}>
                  <span className="todo-icon">
                    <Icon name={t.icon} size={20} />
                  </span>
                  <span className="grow">{t.text}</span>
                  <Icon name="chevron" size={18} className="todo-chevron" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-labelledby="month">
        <div className="panel-head">
          <h2 id="month">Last 30 days</h2>
          <Link href="/reports">See reports</Link>
        </div>
        {month.error && <Notice tone="error">{month.error.message}</Notice>}
        {month.loading && <Spinner />}
        {month.data && (
          <>
            <dl className="figures report-figures">
              <Figure label="Complaints raised" value={month.data.c.totals.raised} />
              <Figure label="Complaints resolved" value={month.data.c.totals.resolved} />
              <Figure
                label="Average time to fix"
                value={duration(month.data.c.resolution.average_hours)}
              />
              <Figure
                label="Fixed within target"
                value={
                  month.data.c.resolution.within_target_percent === null
                    ? 'No data'
                    : `${month.data.c.resolution.within_target_percent}%`
                }
              />
              <Figure label="Service jobs in progress" value={month.data.s.totals.active_now} />
              <Figure label="Providers to approve" value={pendingProviders} />
            </dl>
            <div style={{ marginTop: 14 }}>
              <TrendChart points={month.data.c.trend.points} bucket={month.data.c.trend.bucket} />
            </div>
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="latest">
        <div className="panel-head">
          <h2 id="latest">Latest in your society</h2>
          <Link href="/activity">See all activity</Link>
        </div>
        {latest.error && <Notice tone="error">{latest.error.message}</Notice>}
        {latest.data && latest.data.length === 0 && (
          <p className="muted">Nothing has happened yet.</p>
        )}
        <ul className="activity-list flush">
          {(latest.data ?? []).map((it) => (
            <li key={it.id}>
              <ActivityRow item={it} />
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-labelledby="tasks">
        <div className="panel-head">
          <h2 id="tasks">Common tasks</h2>
          <Link href="/help">How to do things</Link>
        </div>
        <div className="task-grid">
          <TaskLink href="/announcements" icon="megaphone" label="Post a notice" />
          <TaskLink href="/members" icon="userPlus" label="Approve new residents" />
          <TaskLink href="/invitations" icon="mail" label="Create an invitation code" />
          <TaskLink href="/complaints" icon="requests" label="Assign complaints" />
          <TaskLink href="/parking/slots" icon="car" label="Allocate parking slots" />
          <TaskLink href="/services/providers" icon="wrench" label="Add a service provider" />
          <TaskLink href="/structure" icon="building" label="Add buildings and flats" />
          <TaskLink href="/settings" icon="gear" label="Change categories and targets" />
          <TaskLink href="/neighbour" icon="shield" label="Private cases" />
          <TaskLink href="/reports" icon="chart" label="See reports" />
        </div>
      </section>

      <div className="dash-grid">
        <section className="panel" aria-labelledby="c-head">
          <div className="panel-head">
            <h2 id="c-head">Complaints</h2>
            <Link href="/complaints">Open list</Link>
          </div>
          {stats.error && <Notice tone="error">{stats.error.message}</Notice>}
          {stats.data && (
            <>
              <dl className="figures">
                <Figure label="Open" value={stats.data.open} />
                <Figure
                  label="Past target"
                  value={stats.data.overdue}
                  bad={stats.data.overdue > 0}
                />
                <Figure
                  label="Waiting for resident"
                  value={stats.data.awaiting_resident_confirmation}
                />
                <Figure label="Closed" value={stats.data.closed} />
              </dl>
              <p className="rating">
                <Icon name="star" size={18} />
                {stats.data.average_rating === null ? (
                  <span className="muted">No ratings yet</span>
                ) : (
                  <span>
                    <strong>{stats.data.average_rating}</strong> out of 5 from{' '}
                    {stats.data.rating_count}{' '}
                    {stats.data.rating_count === 1 ? 'resident' : 'residents'}
                  </span>
                )}
              </p>
            </>
          )}
        </section>

        <section className="panel" aria-labelledby="p-head">
          <div className="panel-head">
            <h2 id="p-head">Parking</h2>
            <Link href="/parking">Open list</Link>
          </div>
          {parking.error && <Notice tone="error">{parking.error.message}</Notice>}
          {parking.data && (
            <dl className="figures">
              <Figure label="Open reports" value={parking.data.open} />
              <Figure label="To assign" value={parking.data.unassigned} />
              <Figure label="Disputes" value={disputes} bad={disputes > 0} />
              <Figure label="No-parking area" value={kinds.NO_PARKING_ZONE ?? 0} />
            </dl>
          )}
        </section>

        <section className="panel" aria-labelledby="s-head">
          <div className="panel-head">
            <h2 id="s-head">Your society</h2>
            <Link href="/structure">Buildings & flats</Link>
          </div>
          <dl className="figures">
            <Figure label="Buildings" value={x.buildings} />
            <Figure label="Flats" value={x.total_flats} />
            <Figure label="Residents" value={x.registered_residents} />
          </dl>
          <div className="quick-links">
            <Link className="btn secondary small" href="/invitations">
              <Icon name="mail" size={18} /> Invite residents
            </Link>
            <Link className="btn secondary small" href="/members">
              <Icon name="users" size={18} /> Members
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

function TaskLink({ href, icon, label }: { href: string; icon: IconName; label: string }) {
  return (
    <Link href={href} className="task-link">
      <Icon name={icon} size={20} />
      <span>{label}</span>
    </Link>
  );
}

function Figure({ label, value, bad }: { label: string; value: number | string; bad?: boolean }) {
  return (
    <div className={bad ? 'figure bad' : 'figure'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
