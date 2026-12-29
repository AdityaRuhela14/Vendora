import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, MessageSquareWarning, X } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Button, EmptyState, ErrorState, PageLoader, Pagination, StatusBadge, Tabs } from '../../components/ui';
import PromptModal from '../../components/PromptModal';

const TABS = [
  { value: '', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'under_review', label: 'Under review' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'rejected', label: 'Rejected' },
];

export default function AdminDisputesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const status = searchParams.get('status') || '';
  const page = Number(searchParams.get('page') || 1);
  const [decision, setDecision] = useState(null); // { dispute, status: 'resolved' | 'rejected' }
  const [busyId, setBusyId] = useState('');

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-disputes', { status, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/disputes', {
          params: { page, limit: 10, ...(status ? { status } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const setStatus = (value) => {
    const next = new URLSearchParams();
    if (value) next.set('status', value);
    setSearchParams(next);
  };

  const setPage = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next > 1) params.set('page', String(next));
    else params.delete('page');
    setSearchParams(params);
  };

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-disputes'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
    ]);
  };

  const markUnderReview = async (dispute) => {
    setBusyId(dispute.id);
    try {
      await api.patch(`/admin/disputes/${dispute.id}`, { status: 'under_review', resolutionNote: '' });
      toast.info('Dispute marked as under review. The customer has been notified.');
      await invalidate();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not update that dispute.'));
    } finally {
      setBusyId('');
    }
  };

  const submitDecision = async (note) => {
    const { dispute, status: nextStatus } = decision;
    await api.patch(`/admin/disputes/${dispute.id}`, { status: nextStatus, resolutionNote: note });
    toast.success(
      nextStatus === 'resolved' ? 'Dispute resolved. The customer can see your resolution note.' : 'Dispute rejected. The customer has been notified.',
      nextStatus === 'resolved' ? 'Dispute resolved' : 'Dispute rejected',
    );
    await invalidate();
  };

  const disputes = data?.disputes || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Commerce</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Disputes</h1>
        <p className="mt-1.5 text-sm text-muted">
          Customers can raise one dispute per vendor shipment. Work each case from open to under review, then resolve it or reject it with a clear note.
        </p>
      </div>

      <Tabs items={TABS} value={status} onChange={setStatus} />

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading disputes…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : disputes.length === 0 ? (
          <EmptyState
            icon={MessageSquareWarning}
            title={status && status !== 'all' ? 'No disputes with this status' : 'No disputes on record'}
            description="When a customer raises an issue with a shipment, it will appear here for review."
            className="card"
          />
        ) : (
          <div className="space-y-3">
            {disputes.map((dispute) => {
              const open = ['open', 'under_review'].includes(dispute.status);
              return (
                <article key={dispute.id} className="card p-5" data-testid="admin-dispute-card">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge meta={statusOf('dispute', dispute.status)} />
                        <span className="text-xs text-muted">Opened {formatDateTime(dispute.createdAt)}</span>
                      </div>
                      <h2 className="mt-2 font-display text-2xl leading-snug text-forest-950">{dispute.subject}</h2>
                      <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink/80">{dispute.description}</p>
                      <p className="mt-3 text-xs text-muted">
                        Order{' '}
                        <Link to={`/admin/orders/${dispute.orderId}`} className="font-mono text-[13px] font-semibold text-forest-900 underline-offset-2 hover:underline">
                          {dispute.orderNumber || dispute.orderId}
                        </Link>
                        {dispute.vendorName ? ` · ${dispute.vendorName}` : ''} · raised by {dispute.customer?.name || 'Customer'} ({dispute.customer?.email || 'unknown email'})
                      </p>
                      {dispute.resolutionNote && (
                        <p className="mt-3 rounded-2xl border border-line bg-ivory/70 px-4 py-3 text-xs leading-relaxed text-ink/75">
                          <span className="font-semibold text-forest-950">Resolution note:</span> {dispute.resolutionNote}
                        </p>
                      )}
                      {dispute.resolvedAt && <p className="mt-2 text-xs text-muted">Closed {formatDateTime(dispute.resolvedAt)}</p>}
                    </div>

                    {open && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {dispute.status === 'open' && (
                          <Button variant="secondary" size="sm" onClick={() => markUnderReview(dispute)} loading={busyId === dispute.id} data-testid="review-dispute">
                            <Eye className="h-3.5 w-3.5" /> Start review
                          </Button>
                        )}
                        <Button variant="secondary" size="sm" className="text-red-700" onClick={() => setDecision({ dispute, status: 'rejected' })} data-testid="reject-dispute">
                          <X className="h-3.5 w-3.5" /> Reject
                        </Button>
                        <Button size="sm" onClick={() => setDecision({ dispute, status: 'resolved' })} data-testid="resolve-dispute">
                          <Check className="h-3.5 w-3.5" /> Resolve
                        </Button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={setPage} className="mt-6" />
      </div>

      {decision && (
        <PromptModal
          title={decision.status === 'resolved' ? 'Resolve this dispute?' : 'Reject this dispute?'}
          description={
            decision.status === 'resolved'
              ? `“${decision.dispute.subject}” — explain how the issue was put right. The customer sees this note and is notified.`
              : `“${decision.dispute.subject}” — explain why the dispute isn’t upheld. The customer sees this note and is notified.`
          }
          label={decision.status === 'resolved' ? 'Resolution note' : 'Reason for rejecting'}
          placeholder={decision.status === 'resolved' ? 'e.g. A replacement was dispatched and the customer confirmed delivery.' : 'e.g. The shipment was delivered on time and the item matched the listing.'}
          required
          minLength={3}
          requiredMessage="Write a short note for the customer"
          confirmLabel={decision.status === 'resolved' ? 'Mark resolved' : 'Reject dispute'}
          tone={decision.status === 'resolved' ? 'primary' : 'danger'}
          initialValue={decision.dispute.resolutionNote || ''}
          onClose={() => setDecision(null)}
          onSubmit={submitDecision}
          testId="confirm-dispute-decision"
        />
      )}
    </div>
  );
}
