import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ExternalLink, Flag, PackageSearch, ShieldX } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, inr, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Button, EmptyState, ErrorState, Input, PageLoader, Pagination, SafeImage, StatusBadge, Tabs, useConfirm } from '../../components/ui';
import PromptModal from '../../components/PromptModal';
import SearchForm from '../../components/SearchForm';

const TABS = [
  { value: 'pending', label: 'Pending review' },
  { value: 'approved', label: 'Approved' },
  { value: 'flagged', label: 'Flagged' },
  { value: 'removed', label: 'Removed' },
  { value: '', label: 'All' },
];

export default function AdminProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const moderationStatus = searchParams.get('moderationStatus');
  const currentTab = moderationStatus === null ? 'pending' : moderationStatus;
  const status = searchParams.get('status') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);
  const [flagging, setFlagging] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [busyId, setBusyId] = useState('');

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-products', { currentTab, status, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/products', {
          params: {
            page,
            limit: 10,
            ...(currentTab ? { moderationStatus: currentTab } : {}),
            ...(status ? { status } : {}),
            ...(search ? { search } : {}),
          },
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

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-products'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] }),
    ]);
  };

  const moderate = async (product, nextStatus, note = '') => {
    await api.patch(`/admin/products/${product.id}/moderate`, { moderationStatus: nextStatus, note });
    toast.success(
      nextStatus === 'approved' ? `${product.name} is approved${product.status === 'published' ? ' and now live.' : ' (it goes live when the vendor publishes it).'}` : `${product.name} was ${nextStatus}. The vendor has been notified.`,
      nextStatus === 'approved' ? 'Product approved' : nextStatus === 'flagged' ? 'Product flagged' : 'Product removed',
    );
    await invalidate();
  };

  const approve = async (product) => {
    if (product.status !== 'published') {
      const ok = await confirm({
        title: `Approve ${product.name}?`,
        description: 'This listing is still a draft from the vendor. Approval marks it as compliant, but it stays hidden from customers until the vendor publishes it.',
        confirmLabel: 'Approve anyway',
      });
      if (!ok) return;
    }
    setBusyId(product.id);
    try {
      await moderate(product, 'approved');
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not approve that product.'));
    } finally {
      setBusyId('');
    }
  };

  const products = data?.products || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Catalogue</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Product moderation</h1>
        <p className="mt-1.5 text-sm text-muted">
          Only published products with an approved status, an active category and an approved vendor are visible to customers. Flag or remove listings that break the rules.
        </p>
      </div>

      <div className="card space-y-3 p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <Tabs items={TABS} value={currentTab} onChange={(value) => updateParams({ moderationStatus: value, page: 1 })} />
          <SearchForm
            key={search}
            initial={search}
            placeholder="Search product name…"
            ariaLabel="Search products"
            onSubmit={(value) => updateParams({ search: value, page: 1 })}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="label-caps text-[10px] text-muted">Publishing status</span>
          {[
            { value: '', label: 'Any' },
            { value: 'published', label: 'Published' },
            { value: 'draft', label: 'Draft' },
            { value: 'archived', label: 'Archived' },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => updateParams({ status: option.value, page: 1 })}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                status === option.value ? 'border-forest-900 bg-forest-900 text-ivory' : 'border-line bg-cream text-ink/65 hover:border-forest-900/30 hover:text-ink'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading products…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : products.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title={currentTab === 'pending' ? 'Moderation queue is clear' : 'No products found'}
            description={currentTab === 'pending' ? 'New vendor submissions will land here for review.' : 'Try a different tab, search term or publishing filter.'}
            className="card"
          />
        ) : (
          <div className="space-y-3">
            {products.map((product) => {
              const visiblyLive = product.status === 'published' && product.moderationStatus === 'approved' && product.vendor?.status === 'approved';
              return (
                <article key={product.id} className="card p-4 sm:p-5" data-testid="moderation-product-card">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                    <div className="flex min-w-0 flex-1 gap-4">
                      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-sand">
                        <SafeImage src={product.image} alt={product.name} className="h-full w-full object-cover" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge meta={statusOf('moderation', product.moderationStatus)} />
                          <StatusBadge meta={statusOf('product', product.status)} />
                          {visiblyLive && (
                            <Link to={`/products/${product.slug}`} className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest-700 underline-offset-2 hover:underline">
                              Live on storefront <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                        <h2 className="mt-2 font-display text-xl leading-snug text-forest-950">{product.name}</h2>
                        <p className="mt-1 text-xs text-muted">
                          {product.vendor ? (
                            <>
                              By{' '}
                              <Link to={`/vendors/${product.vendor.slug}`} className="font-semibold text-forest-800 underline-offset-2 hover:underline">
                                {product.vendor.businessName}
                              </Link>
                              {product.vendor.status !== 'approved' && <span className="text-clay-700"> (vendor {product.vendor.status})</span>}
                            </>
                          ) : (
                            'Unknown vendor'
                          )}{' '}
                          · {product.category?.name || 'Uncategorised'} · submitted {formatDate(product.createdAt)}
                        </p>
                        <p className="mt-2 text-xs text-ink/70">
                          {product.minPrice === product.maxPrice ? inr(product.minPrice) : `${inr(product.minPrice)} – ${inr(product.maxPrice)}`} · {product.totalStock} in stock
                        </p>
                        {product.moderationNote && ['flagged', 'removed'].includes(product.moderationStatus) && (
                          <p className="mt-2 rounded-xl bg-clay-50 px-3 py-2 text-xs leading-relaxed text-clay-700">
                            <span className="font-semibold">Moderator note:</span> {product.moderationNote}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 lg:flex-col lg:items-stretch">
                      {product.moderationStatus !== 'approved' && (
                        <Button size="sm" onClick={() => approve(product)} loading={busyId === product.id} data-testid="approve-product">
                          <Check className="h-3.5 w-3.5" /> Approve
                        </Button>
                      )}
                      {product.moderationStatus !== 'flagged' && product.moderationStatus !== 'removed' && (
                        <Button variant="secondary" size="sm" onClick={() => setFlagging(product)} data-testid="flag-product">
                          <Flag className="h-3.5 w-3.5" /> Flag for changes
                        </Button>
                      )}
                      {product.moderationStatus !== 'removed' && (
                        <Button variant="ghost" size="sm" className="text-red-700 hover:bg-red-50 hover:text-red-700" onClick={() => setRemoving(product)} data-testid="remove-product">
                          <ShieldX className="h-3.5 w-3.5" /> Remove listing
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>

      {flagging && (
        <PromptModal
          title={`Flag “${flagging.name}”?`}
          description="The vendor is notified and can fix the listing and resubmit. The product stays visible unless you remove it."
          label="What needs fixing?"
          placeholder="e.g. Product images don’t match the description; please add real photos."
          confirmLabel="Flag product"
          initialValue={flagging.moderationNote || ''}
          onClose={() => setFlagging(null)}
          onSubmit={(note) => moderate(flagging, 'flagged', note)}
          testId="confirm-flag-product"
        />
      )}
      {removing && (
        <PromptModal
          title={`Remove “${removing.name}”?`}
          description="The listing is hidden from customers immediately. The vendor is notified with your reason and may edit and resubmit it for review."
          label="Reason for removal"
          placeholder="e.g. Prohibited item / misleading claims."
          required
          minLength={3}
          requiredMessage="Provide a short reason for removing this listing"
          confirmLabel="Remove listing"
          tone="danger"
          onClose={() => setRemoving(null)}
          onSubmit={(note) => moderate(removing, 'removed', note)}
          testId="confirm-remove-product"
        />
      )}
    </div>
  );
}
