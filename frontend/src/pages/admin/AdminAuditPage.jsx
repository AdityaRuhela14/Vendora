import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FileClock } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { Badge, Button, EmptyState, ErrorState, PageLoader, Pagination, Select } from '../../components/ui';
import SearchForm from '../../components/SearchForm';

const ENTITY_TYPES = ['', 'User', 'Vendor', 'Product', 'SKU', 'Order', 'Refund', 'Dispute', 'Review', 'Coupon', 'Category', 'Setting', 'Payment', 'Upload'];

function actionTone(action = '') {
  if (action.startsWith('auth.')) return 'neutral';
  if (['vendor.approved', 'vendor.reinstated', 'payment.captured', 'payment.verified'].includes(action) || action.startsWith('refund.processed')) return 'green';
  if (['vendor.rejected', 'vendor.suspended', 'user.suspended', 'refund.rejected', 'coupon.deleted', 'category.deleted'].includes(action)) return 'red';
  if (action.startsWith('checkout.') || action.startsWith('payment.') || action.startsWith('refund.') || action.startsWith('dispute.')) return 'clay';
  return 'blue';
}

function MetadataBlock({ metadata }) {
  const entries = Object.entries(metadata || {}).filter(([, value]) => value !== '' && value !== null && value !== undefined && !(typeof value === 'object' && value && Object.keys(value).length === 0));
  if (entries.length === 0) return <span className="text-xs text-muted">—</span>;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {entries.map(([key, value]) => (
        <div key={key} className="flex max-w-full gap-1.5">
          <dt className="shrink-0 font-medium text-muted">{key}:</dt>
          <dd className="min-w-0 break-words text-ink/80">{typeof value === 'object' ? JSON.stringify(value) : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function AdminAuditPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const action = searchParams.get('action') || '';
  const entityType = searchParams.get('entityType') || '';
  const actor = searchParams.get('actor') || '';
  const page = Number(searchParams.get('page') || 1);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-audit', { action, entityType, actor, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/audit-logs', {
          params: {
            page,
            limit: 25,
            ...(action ? { action } : {}),
            ...(entityType ? { entityType } : {}),
            ...(actor ? { actor } : {}),
          },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const { data: users = [] } = useQuery({
    queryKey: ['admin-users', 'audit-actors'],
    queryFn: async () => unwrap(await api.get('/admin/users', { params: { limit: 100, role: 'admin' } })).users,
    staleTime: 5 * 60 * 1000,
  });

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || (key === 'page' && Number(value) <= 1)) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next);
  };

  const logs = data?.logs || [];
  const filtersActive = Boolean(action || entityType || actor);

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Governance</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Audit logs</h1>
        <p className="mt-1.5 text-sm text-muted">
          An append-only trail of privileged and money-moving actions: approvals, moderation, refunds, order state changes, settings and more.
        </p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 xl:flex-row xl:items-center">
        <SearchForm
          key={action}
          initial={action}
          placeholder="Filter by action, e.g. vendor.approved or refund…"
          ariaLabel="Filter by action"
          buttonLabel="Filter"
          className="flex min-w-0 flex-1 gap-2"
          inputClassName=""
          onSubmit={(value) => updateParams({ action: value, page: 1 })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="audit-entity">
            Filter by entity type
          </label>
          <Select id="audit-entity" value={entityType} onChange={(event) => updateParams({ entityType: event.target.value, page: 1 })} className="h-11 w-auto">
            {ENTITY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type ? `Entity: ${type}` : 'Any entity type'}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="audit-actor">
            Filter by admin actor
          </label>
          <Select id="audit-actor" value={actor} onChange={(event) => updateParams({ actor: event.target.value, page: 1 })} className="h-11 w-auto">
            <option value="">Any admin actor</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </Select>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setSearchParams(new URLSearchParams())}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading audit trail…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={FileClock}
            title={filtersActive ? 'No audit entries match these filters' : 'No audit entries yet'}
            description={filtersActive ? 'Try a broader action filter, another entity type or clear the actor filter.' : 'Privileged actions will be recorded here as they happen.'}
            action={
              filtersActive ? (
                <Button variant="secondary" onClick={() => setSearchParams(new URLSearchParams())}>
                  Clear filters
                </Button>
              ) : null
            }
            className="card"
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                    <th className="px-5 py-3 font-semibold">When</th>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-4 py-3 font-semibold">Actor</th>
                    <th className="px-4 py-3 font-semibold">Entity</th>
                    <th className="px-5 py-3 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {logs.map((log) => (
                    <tr key={log.id} className="align-top transition-colors hover:bg-ivory/40" data-testid="audit-row">
                      <td className="whitespace-nowrap px-5 py-3.5 text-xs text-ink/75">{formatDateTime(log.createdAt)}</td>
                      <td className="px-4 py-3.5">
                        <Badge tone={actionTone(log.action)} className="font-mono">
                          {log.action}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        {log.actor?.name ? (
                          <>
                            <p className="font-semibold text-forest-950">{log.actor.name}</p>
                            <p className="text-muted">
                              {log.actor.email || log.actorRole}
                              {log.actorRole ? ` · ${log.actorRole}` : ''}
                            </p>
                          </>
                        ) : (
                          <p className="text-muted">{log.actorRole || 'system'}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-semibold text-ink/85">{log.entityType || '—'}</p>
                        {log.entityId && <p className="mt-0.5 break-all font-mono text-[11px] text-muted">{String(log.entityId)}</p>}
                      </td>
                      <td className="px-5 py-3.5">
                        <MetadataBlock metadata={log.metadata} />
                        {log.ip && (
                          <p className="mt-1 text-[11px] text-muted">
                            IP {log.ip}
                            {log.requestId ? ` · request ${log.requestId}` : ''}
                          </p>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>
    </div>
  );
}
