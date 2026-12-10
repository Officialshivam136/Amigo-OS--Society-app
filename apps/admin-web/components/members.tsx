'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Notice, Spinner, TextInput } from '@amigo/ui';
import { ApiError, api } from '@amigo/web-core/client';
import { useAdmin } from './admin-shell';

interface Member {
  id: string;
  role: string;
  status: string;
  relationship: string | null;
  created_at: string;
  user: { id: string; name: string | null; mobile: string };
  flat: { flat_number: string; building: string } | null;
}

const TABS = [
  ['PENDING', 'Waiting for approval'],
  ['ACTIVE', 'Active'],
  ['SUSPENDED', 'Suspended'],
  ['REJECTED', 'Rejected'],
] as const;

const ROLE_LABEL: Record<string, string> = {
  RESIDENT: 'Resident',
  MAINTENANCE_STAFF: 'Maintenance staff',
  SECURITY: 'Security',
  SOCIETY_ADMIN: 'Administrator',
  PROVIDER: 'Service provider',
};

const msg = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong.');

export function MembersView() {
  const { societyId, user } = useAdmin();
  const [tab, setTab] = useState<string>('PENDING');
  const [rows, setRows] = useState<Member[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (cursor?: string) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ status: tab, limit: '25' });
        if (cursor) qs.set('cursor', cursor);
        const p = await api.page<Member>(`/memberships?${qs}`, societyId);
        setRows((prev) => (cursor ? [...prev, ...p.items] : p.items));
        setNext(p.nextCursor);
      } catch (e) {
        setError(msg(e));
      } finally {
        setLoading(false);
      }
    },
    [tab, societyId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(m: Member, status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED', why?: string) {
    setBusyId(m.id);
    setError(null);
    try {
      await api.patch(
        `/memberships/${m.id}`,
        { status, ...(why ? { reason: why } : {}) },
        societyId,
      );
      setRows((prev) => prev.filter((r) => r.id !== m.id));
      setRejecting(null);
      setReason('');
    } catch (e) {
      setError(msg(e));
      if (e instanceof ApiError && e.status === 409) void load(); // someone else changed it: refresh the list
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack">
      <h1>Members</h1>
      <div className="chips" role="group" aria-label="Show">
        {TABS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="chip"
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && rows.length === 0 && <Spinner />}
      {!loading && rows.length === 0 && !error && (
        <Notice tone="info">
          {tab === 'PENDING' ? 'No one is waiting for approval.' : 'Nobody here.'}
        </Notice>
      )}

      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Mobile</th>
                <th>Role</th>
                <th>Flat</th>
                <th>Requested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.user.name ?? <span className="muted">No name</span>}
                    {m.user.id === user.id && (
                      <>
                        {' '}
                        <Badge>You</Badge>
                      </>
                    )}
                  </td>
                  <td>{m.user.mobile}</td>
                  <td>
                    {ROLE_LABEL[m.role] ?? m.role}
                    {m.relationship && (
                      <div className="muted">{m.relationship.replace('_', ' ').toLowerCase()}</div>
                    )}
                  </td>
                  <td>{m.flat ? `${m.flat.building} ${m.flat.flat_number}` : '—'}</td>
                  <td>
                    {new Date(m.created_at).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </td>
                  <td>
                    {m.user.id === user.id ? null : rejecting === m.id ? (
                      <div className="row">
                        <TextInput
                          aria-label="Reason"
                          placeholder="Reason (optional)"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          style={{ marginTop: 0, width: 180 }}
                          maxLength={300}
                        />
                        <Button
                          small
                          variant="danger"
                          disabled={busyId === m.id}
                          onClick={() => decide(m, 'REJECTED', reason.trim() || undefined)}
                        >
                          Reject
                        </Button>
                        <Button
                          small
                          variant="secondary"
                          onClick={() => {
                            setRejecting(null);
                            setReason('');
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <div className="row">
                        {tab === 'PENDING' && (
                          <>
                            <Button
                              small
                              disabled={busyId === m.id}
                              onClick={() => decide(m, 'ACTIVE')}
                            >
                              Approve
                            </Button>
                            <Button
                              small
                              variant="secondary"
                              disabled={busyId === m.id}
                              onClick={() => setRejecting(m.id)}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                        {tab === 'ACTIVE' && (
                          <Button
                            small
                            variant="secondary"
                            disabled={busyId === m.id}
                            onClick={() => decide(m, 'SUSPENDED')}
                          >
                            Suspend
                          </Button>
                        )}
                        {tab === 'SUSPENDED' && (
                          <Button
                            small
                            disabled={busyId === m.id}
                            onClick={() => decide(m, 'ACTIVE')}
                          >
                            Reinstate
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {next && (
        <Button variant="secondary" disabled={loading} onClick={() => load(next)}>
          Load more
        </Button>
      )}
    </div>
  );
}
