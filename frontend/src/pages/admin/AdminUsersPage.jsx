import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff, UserRound, Users } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, formatDateTime, statusOf } from '../../lib/format';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, Input, PageLoader, Pagination, Select, StatusBadge } from '../../components/ui';
import PromptModal from '../../components/PromptModal';
import SearchForm from '../../components/SearchForm';

const ROLES = [
  { value: '', label: 'All roles' },
  { value: 'customer', label: 'Customers' },
  { value: 'vendor', label: 'Vendors' },
  { value: 'admin', label: 'Admins' },
];

const STATUSES = [
  { value: '', label: 'Any status' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
];

export default function AdminUsersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((state) => state.user);

  const role = searchParams.get('role') || '';
  const status = searchParams.get('status') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);
  const [action, setAction] = useState(null); // { type: 'suspend' | 'reactivate', user }

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-users', { role, status, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/users', {
          params: { page, limit: 15, ...(role ? { role } : {}), ...(status ? { status } : {}), ...(search ? { search } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || (key === 'page' && Number(value) <= 1)) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next);
  };

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-vendors'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-applications'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
    ]);
  };

  const submitAction = async (text) => {
    const { type, user } = action;
    if (type === 'suspend') {
      await api.patch(`/admin/users/${user.id}/status`, { status: 'suspended', reason: text });
      toast.info(
        user.role === 'vendor' && user.vendor?.status === 'approved'
          ? `${user.name} can no longer sign in, and their store has been suspended.`
          : `${user.name} can no longer sign in until reactivated.`,
        'Account suspended',
      );
    } else {
      await api.patch(`/admin/users/${user.id}/status`, { status: 'active', reason: text });
      toast.success(
        user.role === 'vendor' && user.vendor?.status === 'suspended'
          ? `${user.name} can sign in again. Their store remains suspended until reinstated from Vendors.`
          : `${user.name} can sign in again.`,
        'Account reactivated',
      );
    }
    await refresh();
  };

  const users = data?.users || [];
  const filtersActive = Boolean(role || status || search);

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">People</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Users</h1>
        <p className="mt-1.5 text-sm text-muted">
          Every account on Vendora. Suspending a user blocks sign-in immediately; suspending a vendor also hides their storefront.
        </p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 xl:flex-row xl:items-center">
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search by name or email…"
          ariaLabel="Search users"
          className="flex min-w-0 flex-1 gap-2"
          inputClassName=""
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="admin-user-role">
            Filter by role
          </label>
          <Select id="admin-user-role" value={role} onChange={(event) => updateParams({ role: event.target.value, page: 1 })} className="h-11 w-auto">
            {ROLES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="admin-user-status">
            Filter by status
          </label>
          <Select id="admin-user-status" value={status} onChange={(event) => updateParams({ status: event.target.value, page: 1 })} className="h-11 w-auto">
            {STATUSES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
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
          <PageLoader label="Loading users…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : users.length === 0 ? (
          <EmptyState
            icon={Users}
            title={filtersActive ? 'No users match these filters' : 'No users yet'}
            description={filtersActive ? 'Try a different search term or clear a filter.' : 'Registered accounts will appear here.'}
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
                    <th className="px-5 py-3 font-semibold">User</th>
                    <th className="px-4 py-3 font-semibold">Role</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Joined</th>
                    <th className="px-4 py-3 font-semibold">Last sign-in</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {users.map((user) => {
                    const isSelf = currentUser?.id === user.id;
                    const roleLabel = { customer: 'Customer', vendor: 'Vendor', admin: 'Admin' }[user.role] || user.role;
                    return (
                      <tr key={user.id} className="align-middle transition-colors hover:bg-ivory/40" data-testid="admin-user-row">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-forest-50 text-forest-800">
                              <UserRound className="h-4.5 w-4.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-forest-950">
                                {user.name}
                                {isSelf && <span className="ml-2 text-[11px] font-medium text-muted">(you)</span>}
                              </p>
                              <p className="truncate text-xs text-muted">{user.email}</p>
                              {user.phone && <p className="text-xs text-muted">{user.phone}</p>}
                              {user.vendor && (
                                <p className="mt-1 text-xs">
                                  <Link to={`/vendors/${user.vendor.slug}`} className="font-semibold text-forest-800 underline-offset-2 hover:underline">
                                    {user.vendor.businessName}
                                  </Link>{' '}
                                  <StatusBadge meta={statusOf('vendor', user.vendor.status)} className="ml-1" />
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <Badge tone={user.role === 'admin' ? 'dark' : user.role === 'vendor' ? 'green' : 'neutral'}>{roleLabel}</Badge>
                        </td>
                        <td className="px-4 py-4">
                          <StatusBadge meta={statusOf('user', user.status)} />
                        </td>
                        <td className="px-4 py-4 text-xs text-ink/75">{formatDate(user.createdAt)}</td>
                        <td className="px-4 py-4 text-xs text-ink/75">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}</td>
                        <td className="px-5 py-4">
                          <div className="flex justify-end">
                            {user.role === 'admin' ? (
                              <span className="text-xs text-muted">Protected</span>
                            ) : user.status === 'active' ? (
                              <Button variant="secondary" size="sm" className="text-clay-700" onClick={() => setAction({ type: 'suspend', user })} data-testid="suspend-user">
                                <ShieldOff className="h-3.5 w-3.5" /> Suspend
                              </Button>
                            ) : (
                              <Button size="sm" onClick={() => setAction({ type: 'reactivate', user })} data-testid="reactivate-user">
                                <ShieldCheck className="h-3.5 w-3.5" /> Reactivate
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>

      {action?.type === 'suspend' && (
        <PromptModal
          title={`Suspend ${action.user.name}?`}
          description={
            action.user.role === 'vendor'
              ? 'They are signed out and blocked from signing in. If their store is approved it is suspended too, hiding all their listings immediately.'
              : 'They are signed out and blocked from signing in until you reactivate the account. Existing paid orders are not affected.'
          }
          label="Reason for suspension"
          hint="Recorded in the audit log. Vendor suspensions are shown to the vendor."
          placeholder="e.g. Fraudulent activity reported on multiple orders."
          required
          minLength={5}
          requiredMessage="Provide a reason (at least 5 characters)"
          confirmLabel="Suspend account"
          tone="danger"
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          testId="confirm-suspend-user"
        />
      )}
      {action?.type === 'reactivate' && (
        <PromptModal
          title={`Reactivate ${action.user.name}?`}
          description={
            action.user.role === 'vendor' && action.user.vendor?.status === 'suspended'
              ? 'Sign-in is restored. Their store stays suspended until you reinstate it from the Vendors page.'
              : 'Sign-in is restored and the account is active again.'
          }
          label="Internal note"
          hint="Optional — recorded in the audit log."
          placeholder="e.g. Identity verified over email."
          confirmLabel="Reactivate account"
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          testId="confirm-reactivate-user"
        />
      )}
    </div>
  );
}
