import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, ShieldAlert, ShieldCheck, Store } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, Input, PageLoader, Pagination, StatusBadge, Tabs } from '../../components/ui';
import PromptModal from '../../components/PromptModal';
import SearchForm from '../../components/SearchForm';

const TABS = [
  { value: '', label: 'Active & suspended' },
  { value: 'approved', label: 'Approved' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'rejected', label: 'Rejected' },
];

export default function AdminVendorsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const status = searchParams.get('status') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);
  const [action, setAction] = useState(null); // { type: 'suspend' | 'reinstate', vendor }

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-vendors', { status, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/vendors', {
          params: { page, limit: 12, ...(status ? { status } : {}), ...(search ? { search } : {}) },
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
      queryClient.invalidateQueries({ queryKey: ['admin-vendors'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-applications'] }),
    ]);
  };

  const submitAction = async (text) => {
    const { type, vendor } = action;
    if (type === 'suspend') {
      await api.post(`/admin/vendors/${vendor.id}/suspend`, { reason: text });
      toast.info(`${vendor.businessName} has been suspended and their listings are hidden from the marketplace.`, 'Vendor suspended');
    } else {
      await api.post(`/admin/vendors/${vendor.id}/reinstate`, { note: text });
      toast.success(`${vendor.businessName} is active again and their approved products are back on the marketplace.`, 'Vendor reinstated');
    }
    await refresh();
  };

  const vendors = data?.vendors || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Vendors</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Vendors</h1>
        <p className="mt-1.5 text-sm text-muted">Suspend a store to hide its products immediately, or reinstate it when issues are resolved.</p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <Tabs items={TABS} value={status} onChange={(value) => updateParams({ status: value, page: 1 })} />
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search name or email…"
          ariaLabel="Search vendors"
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading vendors…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : vendors.length === 0 ? (
          <EmptyState icon={Store} title="No vendors found" description="Try another status tab or clear the search." className="card" />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                    <th className="px-5 py-3 font-semibold">Store</th>
                    <th className="px-4 py-3 font-semibold">Owner</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Products</th>
                    <th className="px-4 py-3 text-right font-semibold">Commission</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {vendors.map((vendor) => (
                    <tr key={vendor.id} className="align-top transition-colors hover:bg-ivory/40" data-testid="admin-vendor-row">
                      <td className="px-5 py-4">
                        <Link to={`/vendors/${vendor.slug}`} className="inline-flex items-center gap-1.5 font-semibold text-forest-950 hover:text-forest-700">
                          {vendor.businessName} <ExternalLink className="h-3 w-3 text-muted" />
                        </Link>
                        <p className="mt-0.5 text-xs text-muted">
                          {vendor.email} · joined {formatDate(vendor.createdAt)}
                        </p>
                        {vendor.status === 'suspended' && vendor.suspensionReason && (
                          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-clay-700">Suspended: {vendor.suspensionReason}</p>
                        )}
                        {vendor.status === 'rejected' && vendor.rejectionReason && (
                          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-clay-700">Rejected: {vendor.rejectionReason}</p>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-ink/85">{vendor.user?.name || '—'}</p>
                        <p className="text-xs text-muted">{vendor.user?.email || ''}</p>
                        {vendor.user?.status === 'suspended' && (
                          <Badge tone="red" className="mt-1">
                            Login suspended
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge meta={statusOf('vendor', vendor.status)} />
                      </td>
                      <td className="px-4 py-4 text-right text-ink/80">
                        {vendor.publishedCount} live
                        <span className="block text-xs text-muted">{vendor.productCount} total</span>
                      </td>
                      <td className="px-4 py-4 text-right text-ink/80">{vendor.commissionRate ?? 10}%</td>
                      <td className="px-5 py-4">
                        <div className="flex justify-end gap-2">
                          {vendor.status === 'approved' && (
                            <Button variant="secondary" size="sm" className="text-clay-700" onClick={() => setAction({ type: 'suspend', vendor })} data-testid="suspend-vendor">
                              <ShieldAlert className="h-3.5 w-3.5" /> Suspend
                            </Button>
                          )}
                          {vendor.status === 'suspended' && (
                            <Button size="sm" onClick={() => setAction({ type: 'reinstate', vendor })} data-testid="reinstate-vendor">
                              <ShieldCheck className="h-3.5 w-3.5" /> Reinstate
                            </Button>
                          )}
                          {!['approved', 'suspended'].includes(vendor.status) && <span className="text-xs text-muted">No actions</span>}
                        </div>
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

      {action?.type === 'suspend' && (
        <PromptModal
          title={`Suspend ${action.vendor.businessName}?`}
          description="Their products are hidden from the marketplace immediately and they receive a notification. Suspension does not cancel existing paid orders."
          label="Reason for suspension"
          placeholder="e.g. Repeated dispatch delays and unresolved quality complaints."
          required
          minLength={5}
          requiredMessage="Provide a reason (at least 5 characters)"
          confirmLabel="Suspend vendor"
          tone="danger"
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          testId="confirm-suspend-vendor"
        />
      )}
      {action?.type === 'reinstate' && (
        <PromptModal
          title={`Reinstate ${action.vendor.businessName}?`}
          description="The store becomes active again and its approved, published products return to the marketplace."
          label="Internal note"
          hint="Optional — recorded in the audit log."
          placeholder="e.g. Issues resolved after a call with the vendor."
          confirmLabel="Reinstate vendor"
          onClose={() => setAction(null)}
          onSubmit={submitAction}
          testId="confirm-reinstate-vendor"
        />
      )}
    </div>
  );
}
