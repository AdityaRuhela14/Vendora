import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileSearch, MapPin, Store, X } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, PageLoader, Pagination, StatusBadge, Tabs, useConfirm } from '../../components/ui';
import PromptModal from '../../components/PromptModal';
import SearchForm from '../../components/SearchForm';

const TABS = [
  { value: 'pending', label: 'Pending review' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'approved', label: 'Approved' },
  { value: 'suspended', label: 'Suspended' },
];

export default function AdminApplicationsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const status = searchParams.get('status') || 'pending';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);
  const [rejecting, setRejecting] = useState(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-applications', { status, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/vendor-applications', {
          params: { status, page, limit: 8, ...(search ? { search } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: async () => unwrap(await api.get('/admin/categories')).categories,
    staleTime: 5 * 60 * 1000,
  });
  const categoryName = (id) => categories.find((category) => category.id === String(id))?.name;

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || (key === 'page' && Number(value) <= 1) || (key === 'status' && value === 'pending')) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next);
  };

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-applications'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-vendors'] }),
    ]);
  };

  const approve = async (application) => {
    await confirm({
      title: `Approve ${application.businessName}?`,
      description: `${application.user?.name || 'This applicant'} becomes a vendor and can publish products immediately. Their storefront goes live with a ${application.commissionRate ?? 10}% platform commission.`,
      confirmLabel: 'Approve vendor',
      onConfirm: async () => {
        try {
          await api.post(`/admin/vendor-applications/${application.id}/approve`);
          toast.success(`${application.businessName} is now a live vendor.`, 'Application approved');
          await invalidate();
        } catch (err) {
          toast.error(apiErrorMessage(err, 'We could not approve that application.'));
          throw err;
        }
      },
    });
  };

  const reject = async (application, reason) => {
    try {
      await api.post(`/admin/vendor-applications/${application.id}/reject`, { reason });
      toast.info(`${application.businessName} was notified and can update and resubmit their application.`, 'Application rejected');
      await invalidate();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not reject that application.'));
      throw err;
    }
  };

  const applications = data?.applications || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Vendors</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Vendor applications</h1>
        <p className="mt-1.5 text-sm text-muted">Review store applications before they go live. Approving an applicant upgrades their account to a vendor.</p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <Tabs items={TABS} value={status} onChange={(value) => updateParams({ status: value, page: 1 })} />
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search business name…"
          ariaLabel="Search applications"
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading applications…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : applications.length === 0 ? (
          <EmptyState
            icon={FileSearch}
            title={status === 'pending' ? 'No applications waiting for review' : 'No applications found'}
            description={status === 'pending' ? 'New vendor applications will appear here for approval.' : 'Try another status tab or clear the search.'}
            className="card"
          />
        ) : (
          <div className="space-y-4">
            {applications.map((application) => (
              <article key={application.id} className="card overflow-hidden" data-testid="application-card">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 bg-ivory/60 px-5 py-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-forest-900 text-ivory">
                      <Store className="h-5 w-5" />
                    </span>
                    <div>
                      <h2 className="font-display text-2xl leading-tight text-forest-950">{application.businessName}</h2>
                      <p className="mt-0.5 text-xs text-muted">
                        Applied {formatDate(application.createdAt)} · {application.user?.name || 'Applicant'} · {application.user?.email || application.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge meta={statusOf('vendor', application.status)} />
                    {application.user?.status === 'suspended' && <Badge tone="red">User suspended</Badge>}
                    <Badge tone="neutral">{application.commissionRate ?? 10}% commission</Badge>
                  </div>
                </div>

                <div className="grid gap-5 px-5 py-5 lg:grid-cols-[1.5fr_1fr]">
                  <div>
                    <p className="label-caps text-[10px] text-muted">About the business</p>
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink/80">{application.description}</p>
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {(application.categories || []).map((categoryId) => (
                        <Badge key={String(categoryId)} tone="green">
                          {categoryName(categoryId) || 'Category'}
                        </Badge>
                      ))}
                      {(application.categories || []).length === 0 && <span className="text-xs text-muted">No categories selected</span>}
                    </div>
                    {application.status === 'rejected' && application.rejectionReason && (
                      <p className="mt-4 rounded-2xl border border-red-100 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-800">
                        <span className="font-semibold">Rejection reason given:</span> {application.rejectionReason}
                      </p>
                    )}
                    {application.status === 'suspended' && application.suspensionReason && (
                      <p className="mt-4 rounded-2xl border border-clay-100 bg-clay-50 px-4 py-3 text-xs leading-relaxed text-clay-700">
                        <span className="font-semibold">Suspension reason:</span> {application.suspensionReason}
                      </p>
                    )}
                  </div>

                  <dl className="space-y-3 rounded-2xl border border-line bg-ivory/50 p-4 text-xs">
                    <div>
                      <dt className="label-caps text-[10px] text-muted">Contact</dt>
                      <dd className="mt-1 text-ink/80">
                        {application.email}
                        <br />
                        {application.phone}
                      </dd>
                    </div>
                    <div>
                      <dt className="label-caps flex items-center gap-1 text-[10px] text-muted">
                        <MapPin className="h-3 w-3" /> Business address
                      </dt>
                      <dd className="mt-1 leading-relaxed text-ink/80">
                        {application.address?.fullName}
                        <br />
                        {application.address?.line1}
                        {application.address?.line2 ? `, ${application.address.line2}` : ''}
                        <br />
                        {application.address?.city}, {application.address?.state} {application.address?.postalCode}
                        <br />
                        {application.address?.country} · {application.address?.phone}
                      </dd>
                    </div>
                    <div>
                      <dt className="label-caps text-[10px] text-muted">GSTIN</dt>
                      <dd className="mt-1 font-mono text-ink/80">{application.gstin || 'Not provided'}</dd>
                    </div>
                  </dl>
                </div>

                {application.status === 'pending' && (
                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 bg-ivory/40 px-5 py-4">
                    <Button variant="secondary" size="sm" onClick={() => setRejecting(application)} data-testid="reject-application">
                      <X className="h-4 w-4" /> Reject with reason
                    </Button>
                    <Button size="sm" onClick={() => approve(application)} data-testid="approve-application">
                      <Check className="h-4 w-4" /> Approve & activate store
                    </Button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>

      {rejecting && (
        <PromptModal
          title={`Reject ${rejecting.businessName}?`}
          description="The applicant is notified with your reason and can update and resubmit their application."
          label="Reason for rejection"
          placeholder="e.g. Please add clearer photos of your workspace and a valid business address."
          required
          minLength={5}
          requiredMessage="Provide a short reason (at least 5 characters)"
          confirmLabel="Reject application"
          tone="danger"
          onClose={() => setRejecting(null)}
          onSubmit={(reason) => reject(rejecting, reason)}
          testId="confirm-reject-application"
        />
      )}
    </div>
  );
}
