import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Star, X } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Button, EmptyState, ErrorState, PageLoader, Pagination, StarRating, StatusBadge, Tabs } from '../../components/ui';
import PromptModal from '../../components/PromptModal';

const TABS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Published' },
  { value: 'rejected', label: 'Rejected' },
  { value: '', label: 'All' },
];

export default function AdminReviewsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const statusParam = searchParams.get('status');
  const status = statusParam === null ? 'pending' : statusParam;
  const page = Number(searchParams.get('page') || 1);
  const [rejecting, setRejecting] = useState(null);
  const [busyId, setBusyId] = useState('');

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-reviews', { status, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/reviews', {
          params: { page, limit: 10, ...(status ? { status } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const setStatus = (value) => {
    const next = new URLSearchParams();
    next.set('status', value);
    setSearchParams(next);
  };

  const setPage = (next) => {
    const params = new URLSearchParams(searchParams);
    if (next > 1) params.set('page', String(next));
    else params.delete('page');
    setSearchParams(params);
  };

  const moderate = async (review, nextStatus, note = '') => {
    await api.patch(`/admin/reviews/${review.id}/moderate`, { status: nextStatus, note });
    toast.success(
      nextStatus === 'approved' ? 'Review published on the product page.' : 'Review rejected. The customer has been notified.',
      nextStatus === 'approved' ? 'Review approved' : 'Review rejected',
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
    ]);
  };

  const approve = async (review) => {
    setBusyId(review.id);
    try {
      await moderate(review, 'approved');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not approve that review.'));
    } finally {
      setBusyId('');
    }
  };

  const reviews = data?.reviews || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Community</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Review moderation</h1>
        <p className="mt-1.5 text-sm text-muted">Only approved reviews appear on product pages and count toward product ratings. Customers can only review paid purchases.</p>
      </div>

      <Tabs items={TABS} value={status} onChange={setStatus} />

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading reviews…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : reviews.length === 0 ? (
          <EmptyState
            icon={Star}
            title={status === 'pending' ? 'No reviews waiting for moderation' : 'No reviews found'}
            description={status === 'pending' ? 'New customer reviews will show up here for a quick check before publishing.' : 'Try a different status tab.'}
            className="card"
          />
        ) : (
          <div className="space-y-3">
            {reviews.map((review) => (
              <article key={review.id} className="card p-5" data-testid="admin-review-card">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StarRating value={review.rating} showValue />
                      <StatusBadge meta={statusOf('review', review.status)} />
                      <span className="text-xs text-muted">{formatDateTime(review.createdAt)}</span>
                    </div>
                    <h2 className="mt-2 font-display text-xl leading-snug text-forest-950">{review.title}</h2>
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink/80">{review.comment}</p>
                    <p className="mt-3 text-xs text-muted">
                      On{' '}
                      {review.product ? (
                        <Link to={`/products/${review.product.slug}`} className="font-semibold text-forest-800 underline-offset-2 hover:underline">
                          {review.product.name}
                        </Link>
                      ) : (
                        'a product'
                      )}{' '}
                      by {review.customer?.name || 'Customer'} ({review.customer?.email || 'unknown email'})
                    </p>
                    {review.adminNote && (
                      <p className="mt-2 rounded-xl bg-ivory px-3 py-2 text-xs leading-relaxed text-ink/70">
                        <span className="font-semibold">Moderator note:</span> {review.adminNote}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {review.status !== 'approved' && (
                      <Button size="sm" onClick={() => approve(review)} loading={busyId === review.id} data-testid="approve-review">
                        <Check className="h-3.5 w-3.5" /> Approve & publish
                      </Button>
                    )}
                    {review.status !== 'rejected' && (
                      <Button variant="secondary" size="sm" className="text-red-700" onClick={() => setRejecting(review)} data-testid="reject-review">
                        <X className="h-3.5 w-3.5" /> Reject
                      </Button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={setPage} className="mt-6" />
      </div>

      {rejecting && (
        <PromptModal
          title="Reject this review?"
          description="It will not appear on the product page. The customer is notified with your note."
          label="Reason (shared with the customer)"
          placeholder="e.g. Contains personal information or promotional links."
          required
          minLength={3}
          requiredMessage="Give the customer a short reason"
          confirmLabel="Reject review"
          tone="danger"
          onClose={() => setRejecting(null)}
          onSubmit={(note) => moderate(rejecting, 'rejected', note)}
          testId="confirm-reject-review"
        />
      )}
    </div>
  );
}
