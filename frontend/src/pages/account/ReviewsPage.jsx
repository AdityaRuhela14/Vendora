import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, statusOf } from '../../lib/format';
import { Button, EmptyState, ErrorState, PageLoader, SafeImage, StarRating, StatusBadge } from '../../components/ui';

export default function ReviewsPage() {
  const { data: reviews = [], isLoading, error, refetch } = useQuery({
    queryKey: ['my-reviews'],
    queryFn: async () => unwrap(await api.get('/reviews/mine')).reviews,
  });

  if (isLoading) return <PageLoader label="Loading your reviews…" />;
  if (error) return <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />;

  return (
    <div className="card p-6 sm:p-8">
      <p className="label-caps text-clay-600">Your voice</p>
      <h2 className="mt-1 text-3xl text-forest-950">My reviews</h2>
      <p className="mt-1.5 text-sm text-muted">Reviews you’ve written for verified purchases. Approved reviews appear on the product page.</p>

      {reviews.length === 0 ? (
        <EmptyState
          icon={Star}
          title="You haven’t reviewed anything yet"
          description="After a paid order arrives, you can share a rating and review right from the order page."
          action={
            <Button as={Link} to="/orders" variant="secondary">
              View my orders
            </Button>
          }
        />
      ) : (
        <ul className="mt-6 space-y-4">
          {reviews.map((review) => (
            <li key={review.id} className="rounded-2xl border border-line bg-ivory/50 p-5">
              <div className="flex items-start gap-4">
                <Link to={review.product ? `/products/${review.product.slug}` : '#'} className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-sand">
                  <SafeImage src={review.product?.image} alt={review.product?.name || ''} className="h-full w-full object-cover" />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Link to={review.product ? `/products/${review.product.slug}` : '#'} className="font-display text-xl text-forest-950 hover:text-forest-700">
                        {review.product?.name || 'Product'}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <StarRating value={review.rating} />
                        <span className="text-xs text-muted">· {formatDate(review.createdAt)}</span>
                      </div>
                    </div>
                    <StatusBadge meta={statusOf('review', review.status)} />
                  </div>
                  <h3 className="mt-2 text-sm font-semibold text-forest-950">{review.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink/75">{review.comment}</p>
                  {review.status === 'rejected' && review.adminNote && (
                    <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-800">Moderator note: {review.adminNote}</p>
                  )}
                  {review.status === 'pending' && <p className="mt-2 text-xs text-muted">Waiting for moderation — usually within a day.</p>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
