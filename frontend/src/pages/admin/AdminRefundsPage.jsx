import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, RotateCcw, X } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime, inr, refundReasonLabel, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, PageLoader, Pagination, StatusBadge, Tabs, useConfirm } from '../../components/ui';
import PromptModal from '../../components/PromptModal';

const TABS = [
  { value: '', label: 'All' },
  { value: 'requested', label: 'Requested' },
  { value: 'processing', label: 'Processing' },
  { value: 'processed', label: 'Processed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'failed', label: 'Failed' },
];

export default function AdminRefundsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const status = searchParams.get('status') || '';
  const page = Number(searchParams.get('page') || 1);
  const [rejecting, setRejecting] = useState(null);
  const [busyId, setBusyId] = useState('');

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-refunds', { status, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/refunds', {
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
      queryClient.invalidateQueries({ queryKey: ['admin-refunds'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-order'] }),
    ]);
  };

  const approve = async (refund) => {
    await confirm({
      title: `Refund ${inr(refund.amount)}?`,
      description: `The refund is sent to the customer’s original payment method through the payment provider for order ${refund.orderNumber || ''}. The server re-checks that this never exceeds the amount actually paid. This cannot be undone.`,
      confirmLabel: `Approve & refund ${inr(refund.amount)}`,
      cancelLabel: 'Not now',
      onConfirm: async () => {
        setBusyId(refund.id);
        try {
          const result = unwrap(await api.post(`/admin/refunds/${refund.id}/approve`, { note: '' }));
          toast.success(result.message || 'Refund processed successfully.', result.alreadyProcessed ? 'Already processed' : 'Refund processed');
          await invalidate();
        } catch (err) {
          toast.error(apiErrorMessage(err, 'The refund could not be processed. Check the payment provider configuration and try again.'), 'Refund failed');
          await invalidate();
          throw err;
        } finally {
          setBusyId('');
        }
      },
    });
  };

  const reject = async (refund, note) => {
    try {
      await api.post(`/admin/refunds/${refund.id}/reject`, { note });
      toast.info('Refund request rejected. The customer has been notified.', 'Refund rejected');
      await invalidate();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not reject that refund request.'));
      throw err;
    }
  };

  const refunds = data?.refunds || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Commerce</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Refund requests</h1>
        <p className="mt-1.5 text-sm text-muted">
          Approving a request refunds the shipment total through the original payment method. Amounts are computed and capped server-side so a refund can never exceed what the customer paid.
        </p>
      </div>

      <Tabs items={TABS} value={status} onChange={setStatus} />

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading refund requests…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : refunds.length === 0 ? (
          <EmptyState
            icon={RotateCcw}
            title={status === 'requested' ? 'No refunds waiting for a decision' : 'No refund requests found'}
            description={status === 'requested' ? 'New customer refund requests will appear here for review.' : 'Try a different status tab.'}
            className="card"
          />
        ) : (
          <div className="space-y-3">
            {refunds.map((refund) => {
              const decidable = ['requested', 'processing', 'failed'].includes(refund.status);
              return (
                <article key={refund.id} className="card p-5" data-testid="admin-refund-card">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge meta={statusOf('refund', refund.status)} />
                        {refund.isLatePayment && (
                          <Badge tone="amber">Late payment · auto refund</Badge>
                        )}
                        <span className="text-xs text-muted">Requested {formatDateTime(refund.createdAt)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <p className="font-display text-3xl leading-none text-forest-950">{inr(refund.amount)}</p>
                        <p className="text-sm text-muted">
                          Order{' '}
                          <Link to={`/admin/orders/${refund.orderId}`} className="font-mono text-[13px] font-semibold text-forest-900 underline-offset-2 hover:underline">
                            {refund.orderNumber || refund.orderId}
                          </Link>
                          {refund.group?.vendorName ? ` · ${refund.group.vendorName}` : ''}
                        </p>
                      </div>
                      <p className="mt-2 text-sm text-ink/80">
                        <span className="font-semibold">{refundReasonLabel(refund.reasonCategory)}</span> — {refund.reason}
                      </p>
                      <p className="mt-1.5 text-xs text-muted">
                        Customer: {refund.customer?.name || 'Customer'} ({refund.customer?.email || 'unknown email'})
                        {refund.group ? ` · shipment value ${inr(refund.group.total)} · shipment status ${statusOf('order', refund.group.status).label}` : ''}
                      </p>
                      {refund.adminNote && (
                        <p className="mt-2 rounded-xl bg-ivory px-3 py-2 text-xs leading-relaxed text-ink/70">
                          <span className="font-semibold">Admin note:</span> {refund.adminNote}
                        </p>
                      )}
                      {refund.failureReason && (
                        <p className="mt-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-800">
                          <span className="font-semibold">Last attempt failed:</span> {refund.failureReason}
                        </p>
                      )}
                      {refund.processedAt && (
                        <p className="mt-2 text-xs text-muted">
                          Finalised {formatDateTime(refund.processedAt)}
                          {refund.providerRefundId ? ` · provider refund ${refund.providerRefundId}` : ''}
                        </p>
                      )}
                    </div>

                    {decidable && (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        {refund.status !== 'processing' && (
                          <Button variant="secondary" size="sm" className="text-red-700" onClick={() => setRejecting(refund)} data-testid="reject-refund">
                            <X className="h-3.5 w-3.5" /> Reject
                          </Button>
                        )}
                        <Button size="sm" onClick={() => approve(refund)} loading={busyId === refund.id} data-testid="approve-refund">
                          <Check className="h-3.5 w-3.5" /> {refund.status === 'failed' ? 'Retry refund' : 'Approve & refund'}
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

      {rejecting && (
        <PromptModal
          title={`Reject the ${inr(rejecting.amount)} refund request?`}
          description="No money is moved. The customer is notified with your note and can open a dispute if they disagree."
          label="Reason for rejection (shared with the customer)"
          placeholder="e.g. The shipment was delivered and signed for; the item matches the listing photos."
          required
          minLength={3}
          requiredMessage="Give the customer a short reason"
          confirmLabel="Reject refund"
          tone="danger"
          onClose={() => setRejecting(null)}
          onSubmit={(note) => reject(rejecting, note)}
          testId="confirm-reject-refund"
        />
      )}
    </div>
  );
}
