'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button, Icon, Notice, Spinner } from '@amigo/ui';
import { api, useApi } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';
import { BarList, TrendChart, downloadCsv, duration, slotLabel, type TrendPoint } from './charts';

interface Head {
  from: string;
  to: string;
  days: number;
  timezone: string;
}
interface Trend {
  bucket: 'day' | 'week' | 'month';
  points: TrendPoint[];
}

interface ComplaintReport extends Head {
  totals: {
    raised: number;
    resolved: number;
    closed: number;
    reopened: number;
    rejected: number;
    open_now: number;
    overdue_now: number;
  };
  resolution: {
    average_hours: number | null;
    median_hours: number | null;
    within_target_percent: number | null;
    with_target: number;
  };
  rating: { average: number | null; count: number };
  by_category: {
    id: string;
    name: string;
    raised: number;
    resolved: number;
    open_now: number;
    average_hours: number | null;
  }[];
  by_status: { status: string; label: string; count: number }[];
  by_priority: { priority: string; label: string; count: number }[];
  by_building: { id: string | null; name: string; raised: number }[];
  trend: Trend;
  overdue: {
    id: string;
    number: string;
    title: string;
    category: string;
    flat: string | null;
    location_type: string;
    location_reference: string | null;
    assignee: string | null;
    due_at: string;
    hours_late: number;
  }[];
}

interface ParkingReport extends Head {
  totals: {
    raised: number;
    resolved: number;
    open_now: number;
    disputes: number;
    average_hours: number | null;
  };
  by_category: {
    category: string;
    label: string;
    raised: number;
    resolved: number;
    open_now: number;
    average_hours: number | null;
  }[];
  trend: Trend;
}

interface ProviderReport extends Head {
  totals: {
    requested: number;
    completed: number;
    cancelled: number;
    disputed: number;
    active_now: number;
    waiting_for_provider_now: number;
    providers_active: number;
    pending_approvals: number;
  };
  by_category: { id: string; name: string; requested: number }[];
  providers: {
    id: string;
    business_name: string;
    categories: string[];
    verification_status: string;
    active: boolean;
    jobs: number;
    completed: number;
    cancelled: number;
    disputed: number;
    in_hand: number;
    completion_percent: number | null;
    average_completion_hours: number | null;
    average_rating: number | null;
    rating_count: number;
  }[];
}

interface ParticipationReport extends Head {
  totals: {
    residents: number;
    flats: number;
    flats_registered: number;
    flats_registered_percent: number | null;
    joined: number;
    waiting_for_approval: number;
    residents_active: number;
    residents_active_percent: number | null;
  };
  used: { complaints: number; parking: number; services: number };
  by_building: {
    id: string;
    name: string;
    flats: number;
    flats_registered: number;
    residents: number;
    residents_active: number;
    active_percent: number | null;
  }[];
}

const TABS = [
  { key: 'complaints', label: 'Complaints' },
  { key: 'parking', label: 'Parking' },
  { key: 'providers', label: 'Home services' },
  { key: 'participation', label: 'Residents' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const LOCATION: Record<string, string> = {
  INSIDE_FLAT: 'Inside the flat',
  COMMON_AREA: 'Common area',
  LIFT: 'Lift',
  PARKING_AREA: 'Parking area',
  GARDEN: 'Garden',
  OTHER: 'Elsewhere',
};

/** Today as YYYY-MM-DD on this computer's calendar. */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const PRESETS = [
  { key: '7', label: 'Last 7 days', range: () => ({ from: daysAgo(6), to: today() }) },
  { key: '30', label: 'Last 30 days', range: () => ({ from: daysAgo(29), to: today() }) },
  { key: '90', label: 'Last 90 days', range: () => ({ from: daysAgo(89), to: today() }) },
  {
    key: 'year',
    label: 'This year',
    range: () => ({ from: `${new Date().getFullYear()}-01-01`, to: today() }),
  },
] as const;

const longDate = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
const pct = (n: number | null) => (n === null ? 'No data' : `${n}%`);

export function ReportsView() {
  const { societyId, isAdmin } = useAdmin();
  const [tab, setTab] = useState<Tab>('complaints');
  const [preset, setPreset] = useState<string>('30');
  const [range, setRange] = useState(PRESETS[1].range());
  const [custom, setCustom] = useState(range);

  const q = `from=${range.from}&to=${range.to}`;
  const report = useApi(
    () => api.get<unknown>(`/admin/reports/${tab}?${q}`, societyId),
    [societyId, tab, q],
  );

  if (!isAdmin) return <Notice tone="warn">Only society administrators can see reports.</Notice>;

  const file = (name: string) => `${name}-${range.from}-to-${range.to}.csv`;

  return (
    <div className="stack reports">
      <div>
        <h1>Reports</h1>
        <p className="muted" style={{ margin: 0 }}>
          How your society is doing over a period. Download any table to open it in Excel or Google
          Sheets.
        </p>
      </div>

      <div className="report-controls">
        <div className="chips" role="group" aria-label="Period">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className="chip"
              aria-pressed={preset === p.key}
              onClick={() => {
                setPreset(p.key);
                setRange(p.range());
                setCustom(p.range());
              }}
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            aria-pressed={preset === 'custom'}
            onClick={() => setPreset('custom')}
          >
            Choose dates
          </button>
        </div>
        {preset === 'custom' && (
          <form
            className="report-dates"
            onSubmit={(e) => {
              e.preventDefault();
              setRange(custom);
            }}
          >
            <label className="field">
              From
              <input
                type="date"
                className="input"
                value={custom.from}
                max={custom.to}
                onChange={(e) => setCustom({ ...custom, from: e.target.value })}
                required
              />
            </label>
            <label className="field">
              To
              <input
                type="date"
                className="input"
                value={custom.to}
                min={custom.from}
                max={today()}
                onChange={(e) => setCustom({ ...custom, to: e.target.value })}
                required
              />
            </label>
            <Button type="submit">Show report</Button>
          </form>
        )}
      </div>

      <nav className="section-tabs" aria-label="Reports">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className="section-tab"
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <p className="report-period">
        {longDate(range.from)} to {longDate(range.to)}
        {report.loading && <Spinner />}
      </p>

      {report.error && <Notice tone="error">{report.error.message}</Notice>}
      {report.data !== undefined && !report.error && (
        <>
          {tab === 'complaints' && <Complaints r={report.data as ComplaintReport} file={file} />}
          {tab === 'parking' && <Parking r={report.data as ParkingReport} file={file} />}
          {tab === 'providers' && <Providers r={report.data as ProviderReport} file={file} />}
          {tab === 'participation' && (
            <Participation r={report.data as ParticipationReport} file={file} />
          )}
        </>
      )}
      <p className="muted">
        Private neighbour complaints are never included in reports, to protect the people involved.
      </p>
    </div>
  );
}

// ───────────── Shared pieces ─────────────

function Figure({ label, value, bad }: { label: string; value: ReactNode; bad?: boolean }) {
  return (
    <div className={bad ? 'figure bad' : 'figure'}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Panel({
  title,
  action,
  children,
  id,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  id: string;
}) {
  return (
    <section className="panel" aria-labelledby={id}>
      <div className="panel-head">
        <h2 id={id}>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="secondary" small onClick={onClick}>
      <Icon name="inbox" size={16} /> Download CSV
    </Button>
  );
}

function TrendPanel({
  id,
  title,
  trend,
  labels,
  file,
}: {
  id: string;
  title: string;
  trend: Trend;
  labels: { raised: string; resolved: string };
  file: string;
}) {
  const by = trend.bucket === 'day' ? 'Day' : trend.bucket === 'week' ? 'Week' : 'Month';
  return (
    <Panel
      id={id}
      title={title}
      action={
        <CsvButton
          onClick={() =>
            downloadCsv(
              file,
              ['From', 'To', labels.raised, labels.resolved],
              trend.points.map((p) => [p.start, p.end, p.raised, p.resolved]),
            )
          }
        />
      }
    >
      <p className="muted chart-note">
        {by === 'Day' ? 'Day by day.' : by === 'Week' ? 'Week by week.' : 'Month by month.'} Point
        at a column to see its numbers.
      </p>
      <TrendChart points={trend.points} bucket={trend.bucket} labels={labels} />
      <details className="chart-table">
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">{by}</th>
                <th scope="col">{labels.raised}</th>
                <th scope="col">{labels.resolved}</th>
              </tr>
            </thead>
            <tbody>
              {trend.points.map((p) => (
                <tr key={p.start}>
                  <td>{slotLabel(p, trend.bucket)}</td>
                  <td>{p.raised}</td>
                  <td>{p.resolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Panel>
  );
}

// ───────────── Complaints ─────────────

function Complaints({ r, file }: { r: ComplaintReport; file: (n: string) => string }) {
  const t = r.totals;
  return (
    <>
      <dl className="figures panel report-figures">
        <Figure label="Raised" value={t.raised} />
        <Figure label="Resolved" value={t.resolved} />
        <Figure label="Average time to fix" value={duration(r.resolution.average_hours)} />
        <Figure
          label="Fixed within target"
          value={pct(r.resolution.within_target_percent)}
          bad={(r.resolution.within_target_percent ?? 100) < 70}
        />
        <Figure label="Reopened" value={t.reopened} bad={t.reopened > 0} />
        <Figure label="Open now" value={t.open_now} />
        <Figure label="Past target now" value={t.overdue_now} bad={t.overdue_now > 0} />
      </dl>
      <p className="rating">
        <Icon name="star" size={18} />
        {r.rating.average === null ? (
          <span className="muted">No ratings from residents in this period</span>
        ) : (
          <span>
            Residents rated the work <strong>{r.rating.average}</strong> out of 5 ({r.rating.count}{' '}
            {r.rating.count === 1 ? 'rating' : 'ratings'})
          </span>
        )}
        {r.resolution.median_hours !== null && (
          <span className="muted">
            Half of all complaints were fixed in{' '}
            {r.resolution.median_hours < 1 ? 'under an hour' : duration(r.resolution.median_hours)}.
          </span>
        )}
      </p>

      <TrendPanel
        id="c-trend"
        title="Complaints raised and resolved"
        trend={r.trend}
        labels={{ raised: 'Raised', resolved: 'Resolved' }}
        file={file('complaints-trend')}
      />

      <Panel
        id="c-cat"
        title="By category"
        action={
          <CsvButton
            onClick={() =>
              downloadCsv(
                file('complaints-by-category'),
                ['Category', 'Raised', 'Resolved', 'Open now', 'Average hours to fix'],
                r.by_category.map((c) => [
                  c.name,
                  c.raised,
                  c.resolved,
                  c.open_now,
                  c.average_hours,
                ]),
              )
            }
          />
        }
      >
        {r.by_category.length === 0 ? (
          <p className="muted">No complaints in this period.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  <th scope="col">Raised</th>
                  <th scope="col">Resolved</th>
                  <th scope="col">Open now</th>
                  <th scope="col">Average time to fix</th>
                </tr>
              </thead>
              <tbody>
                {r.by_category.map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td>{c.raised}</td>
                    <td>{c.resolved}</td>
                    <td>{c.open_now}</td>
                    <td>{duration(c.average_hours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="report-grid">
        <Panel id="c-status" title="Where they stand now">
          <p className="muted chart-note">
            Complaints raised in this period, by their status today.
          </p>
          <BarList
            rows={r.by_status.map((s) => ({ key: s.status, label: s.label, value: s.count }))}
          />
        </Panel>
        <Panel id="c-bld" title="By building">
          <p className="muted chart-note">Counted by where the resident lives.</p>
          <BarList
            rows={r.by_building.map((b) => ({
              key: b.id ?? 'none',
              label: b.name,
              value: b.raised,
            }))}
          />
        </Panel>
        <Panel id="c-pri" title="By urgency">
          <BarList
            rows={r.by_priority.map((p) => ({ key: p.priority, label: p.label, value: p.count }))}
          />
        </Panel>
      </div>

      <Panel
        id="c-late"
        title="Past their target time now"
        action={
          r.overdue.length > 0 && (
            <CsvButton
              onClick={() =>
                downloadCsv(
                  file('complaints-overdue'),
                  [
                    'Number',
                    'Title',
                    'Category',
                    'Flat',
                    'Where',
                    'Assigned to',
                    'Target',
                    'Hours late',
                  ],
                  r.overdue.map((o) => [
                    o.number,
                    o.title,
                    o.category,
                    o.flat,
                    LOCATION[o.location_type] ?? o.location_type,
                    o.assignee,
                    o.due_at,
                    o.hours_late,
                  ]),
                )
              }
            />
          )
        }
      >
        {r.overdue.length === 0 ? (
          <p className="all-clear">
            <Icon name="check" size={20} /> Nothing is past its target time.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Complaint</th>
                  <th scope="col">Category</th>
                  <th scope="col">Flat</th>
                  <th scope="col">Assigned to</th>
                  <th scope="col">Late by</th>
                </tr>
              </thead>
              <tbody>
                {r.overdue.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/complaints/${o.id}`} className="code">
                        {o.number}
                      </Link>{' '}
                      {o.title}
                    </td>
                    <td>{o.category}</td>
                    <td>
                      {o.flat ?? 'None'}
                      {o.location_type !== 'INSIDE_FLAT' && (
                        <span className="muted"> ({LOCATION[o.location_type]})</span>
                      )}
                    </td>
                    <td>{o.assignee ?? <span className="muted">Nobody yet</span>}</td>
                    <td className="bad-text">{duration(o.hours_late)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {r.totals.overdue_now > r.overdue.length && (
          <p className="muted">
            Showing the {r.overdue.length} most late. <Link href="/complaints">Open the list</Link>{' '}
            to see all {r.totals.overdue_now}.
          </p>
        )}
      </Panel>
    </>
  );
}

// ───────────── Parking ─────────────

function Parking({ r, file }: { r: ParkingReport; file: (n: string) => string }) {
  const t = r.totals;
  return (
    <>
      <dl className="figures panel report-figures">
        <Figure label="Reported" value={t.raised} />
        <Figure label="Resolved" value={t.resolved} />
        <Figure label="Average time to resolve" value={duration(t.average_hours)} />
        <Figure label="Disputes reported" value={t.disputes} bad={t.disputes > 0} />
        <Figure label="Open now" value={t.open_now} />
      </dl>
      <TrendPanel
        id="p-trend"
        title="Parking problems reported and resolved"
        trend={r.trend}
        labels={{ raised: 'Reported', resolved: 'Resolved' }}
        file={file('parking-trend')}
      />
      <Panel
        id="p-cat"
        title="By kind of problem"
        action={
          <CsvButton
            onClick={() =>
              downloadCsv(
                file('parking-by-kind'),
                ['Kind', 'Reported', 'Resolved', 'Open now', 'Average hours to resolve'],
                r.by_category.map((c) => [
                  c.label,
                  c.raised,
                  c.resolved,
                  c.open_now,
                  c.average_hours,
                ]),
              )
            }
          />
        }
      >
        {r.by_category.length === 0 ? (
          <p className="muted">No parking problems in this period.</p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Reported</th>
                  <th scope="col">Resolved</th>
                  <th scope="col">Open now</th>
                  <th scope="col">Average time to resolve</th>
                </tr>
              </thead>
              <tbody>
                {r.by_category.map((c) => (
                  <tr key={c.category}>
                    <td>
                      <Link href={`/parking?category=${c.category}`}>{c.label}</Link>
                    </td>
                    <td>{c.raised}</td>
                    <td>{c.resolved}</td>
                    <td>{c.open_now}</td>
                    <td>{duration(c.average_hours)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}

// ───────────── Providers ─────────────

const VERIFY: Record<string, string> = {
  PENDING: 'Waiting for approval',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

function Providers({ r, file }: { r: ProviderReport; file: (n: string) => string }) {
  const t = r.totals;
  return (
    <>
      <dl className="figures panel report-figures">
        <Figure label="Requested" value={t.requested} />
        <Figure label="Completed" value={t.completed} />
        <Figure label="Cancelled" value={t.cancelled} />
        <Figure label="Disputed" value={t.disputed} bad={t.disputed > 0} />
        <Figure label="Active now" value={t.active_now} />
        <Figure
          label="Waiting for a provider"
          value={t.waiting_for_provider_now}
          bad={t.waiting_for_provider_now > 0}
        />
        <Figure label="Providers working" value={t.providers_active} />
        <Figure label="Providers to approve" value={t.pending_approvals} />
      </dl>
      {t.pending_approvals > 0 && (
        <Notice tone="info">
          {t.pending_approvals} {t.pending_approvals === 1 ? 'provider is' : 'providers are'}{' '}
          waiting for approval. <Link href="/services/providers">Review providers</Link>
        </Notice>
      )}
      <Panel
        id="s-prov"
        title="How each provider is doing"
        action={
          r.providers.length > 0 && (
            <CsvButton
              onClick={() =>
                downloadCsv(
                  file('provider-performance'),
                  [
                    'Provider',
                    'Services',
                    'Status',
                    'Jobs',
                    'Completed',
                    'Completed %',
                    'Average hours to complete',
                    'Average rating',
                    'Ratings',
                    'Cancelled',
                    'Disputed',
                  ],
                  r.providers.map((p) => [
                    p.business_name,
                    p.categories.join('; '),
                    VERIFY[p.verification_status] ?? p.verification_status,
                    p.jobs,
                    p.completed,
                    p.completion_percent,
                    p.average_completion_hours,
                    p.average_rating,
                    p.rating_count,
                    p.cancelled,
                    p.disputed,
                  ]),
                )
              }
            />
          )
        }
      >
        <p className="muted chart-note">
          Jobs requested in this period, by the provider who has them.
        </p>
        {r.providers.length === 0 ? (
          <p className="muted">
            No service providers yet. <Link href="/services/providers">Add a provider</Link>
          </p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Provider</th>
                  <th scope="col">Jobs</th>
                  <th scope="col">Completed</th>
                  <th scope="col">Average time</th>
                  <th scope="col">Rating</th>
                  <th scope="col">Disputed</th>
                </tr>
              </thead>
              <tbody>
                {r.providers.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link href={`/services/providers/${p.id}`}>{p.business_name}</Link>
                      <div className="muted small-text">
                        {p.categories.join(', ') || 'No services chosen'}
                        {p.verification_status !== 'VERIFIED' &&
                          `, ${VERIFY[p.verification_status].toLowerCase()}`}
                        {p.verification_status === 'VERIFIED' && !p.active && ', not active'}
                      </div>
                    </td>
                    <td>{p.jobs}</td>
                    <td>
                      {p.completed}
                      {p.completion_percent !== null && (
                        <span className="muted"> ({p.completion_percent}%)</span>
                      )}
                    </td>
                    <td>{duration(p.average_completion_hours)}</td>
                    <td>
                      {p.average_rating === null ? (
                        <span className="muted">None</span>
                      ) : (
                        `${p.average_rating} of 5 (${p.rating_count})`
                      )}
                    </td>
                    <td className={p.disputed ? 'bad-text' : undefined}>{p.disputed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel id="s-cat" title="Services people asked for">
        <BarList
          rows={r.by_category.map((c) => ({ key: c.id, label: c.name, value: c.requested }))}
        />
      </Panel>
    </>
  );
}

// ───────────── Participation ─────────────

function Participation({ r, file }: { r: ParticipationReport; file: (n: string) => string }) {
  const t = r.totals;
  return (
    <>
      <dl className="figures panel report-figures">
        <Figure label="Residents" value={t.residents} />
        <Figure
          label="Flats with a resident on Amigo"
          value={`${t.flats_registered} of ${t.flats}`}
        />
        <Figure label="Used Amigo in this period" value={pct(t.residents_active_percent)} />
        <Figure label="Joined in this period" value={t.joined} />
        <Figure
          label="Waiting for approval"
          value={t.waiting_for_approval}
          bad={t.waiting_for_approval > 0}
        />
      </dl>
      {t.waiting_for_approval > 0 && (
        <Notice tone="info">
          {t.waiting_for_approval} {t.waiting_for_approval === 1 ? 'person is' : 'people are'}{' '}
          waiting to join. <Link href="/members">Review requests</Link>
        </Notice>
      )}
      <div className="report-grid">
        <Panel id="r-used" title="What residents used">
          <p className="muted chart-note">
            Number of residents who raised at least one in this period.
          </p>
          <BarList
            unit="residents"
            rows={[
              { key: 'c', label: 'Complaints', value: r.used.complaints },
              { key: 'p', label: 'Parking reports', value: r.used.parking },
              { key: 's', label: 'Home services', value: r.used.services },
            ]}
          />
        </Panel>
      </div>
      <Panel
        id="r-bld"
        title="By building"
        action={
          r.by_building.length > 0 && (
            <CsvButton
              onClick={() =>
                downloadCsv(
                  file('residents-by-building'),
                  [
                    'Building',
                    'Flats',
                    'Flats with a resident',
                    'Residents',
                    'Used Amigo',
                    'Used Amigo %',
                  ],
                  r.by_building.map((b) => [
                    b.name,
                    b.flats,
                    b.flats_registered,
                    b.residents,
                    b.residents_active,
                    b.active_percent,
                  ]),
                )
              }
            />
          )
        }
      >
        {r.by_building.length === 0 ? (
          <p className="muted">
            No buildings yet. <Link href="/structure">Add buildings and flats</Link>
          </p>
        ) : (
          <div className="table-scroll">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Building</th>
                  <th scope="col">Flats with a resident</th>
                  <th scope="col">Residents</th>
                  <th scope="col">Used Amigo</th>
                </tr>
              </thead>
              <tbody>
                {r.by_building.map((b) => (
                  <tr key={b.id}>
                    <td>{b.name}</td>
                    <td>
                      {b.flats_registered} of {b.flats}
                    </td>
                    <td>{b.residents}</td>
                    <td>
                      {b.residents_active}
                      {b.active_percent !== null && (
                        <span className="muted"> ({b.active_percent}%)</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
