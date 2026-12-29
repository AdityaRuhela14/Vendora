import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, PackagePlus, PackageSearch, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { inr, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Button, EmptyState, ErrorState, PageLoader, Pagination, SafeImage, Select, StatusBadge, useConfirm } from '../../components/ui';
import SearchForm from '../../components/SearchForm';

export default function VendorProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const status = searchParams.get('status') || '';
  const moderationStatus = searchParams.get('moderationStatus') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['vendor-products', { status, moderationStatus, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/vendor/products', {
          params: {
            page,
            limit: 10,
            ...(status ? { status } : {}),
            ...(moderationStatus ? { moderationStatus } : {}),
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

  const removeProduct = async (product) => {
    await confirm({
      title: `Delete “${product.name}”?`,
      description:
        'Products with order history or reserved stock are archived instead of deleted so past orders stay intact. This cannot be undone.',
      confirmLabel: 'Delete product',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const result = unwrap(await api.delete(`/vendor/products/${product.id}`));
          if (result.archived) toast.info('This product has order history, so it was archived and hidden from the storefront.', 'Archived instead');
          else toast.info('Product deleted.', 'Deleted');
          await queryClient.invalidateQueries({ queryKey: ['vendor-products'] });
          await queryClient.invalidateQueries({ queryKey: ['vendor-analytics'] });
        } catch (err) {
          toast.error(apiErrorMessage(err, 'We could not delete that product.'));
          throw err;
        }
      },
    });
  };

  const products = data?.products || [];
  const filtersActive = Boolean(status || moderationStatus || search);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Catalogue</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Products</h1>
          <p className="mt-1.5 text-sm text-muted">Create listings, manage variants and keep an eye on moderation.</p>
        </div>
        <Button as={Link} to="/vendor/products/new" data-testid="new-product">
          <Plus className="h-4 w-4" /> New product
        </Button>
      </div>

      <div className="card p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <SearchForm
            key={search}
            initial={search}
            placeholder="Search products by name…"
            ariaLabel="Search products"
            className="flex min-w-0 flex-1 gap-2"
            inputClassName=""
            onSubmit={(value) => updateParams({ search: value, page: 1 })}
          />
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="vendor-product-status">
              Filter by publishing status
            </label>
            <Select id="vendor-product-status" value={status} onChange={(event) => updateParams({ status: event.target.value, page: 1 })} className="h-11 w-auto">
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </Select>
            <label className="sr-only" htmlFor="vendor-product-moderation">
              Filter by moderation status
            </label>
            <Select id="vendor-product-moderation" value={moderationStatus} onChange={(event) => updateParams({ moderationStatus: event.target.value, page: 1 })} className="h-11 w-auto">
              <option value="">All moderation</option>
              <option value="pending">Pending review</option>
              <option value="approved">Approved</option>
              <option value="flagged">Flagged</option>
              <option value="removed">Removed</option>
            </Select>
            {filtersActive && (
              <Button variant="ghost" onClick={() => setSearchParams(new URLSearchParams())}>
                Clear filters
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading your products…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : products.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title={filtersActive ? 'No products match these filters' : 'Your shelves are empty'}
            description={
              filtersActive
                ? 'Try clearing a filter or searching for a different name.'
                : 'Add your first product with variants and stock, then publish it for review. Once approved, it goes live on the marketplace.'
            }
            action={
              filtersActive ? (
                <Button variant="secondary" onClick={() => setSearchParams(new URLSearchParams())}>
                  Clear filters
                </Button>
              ) : (
                <Button as={Link} to="/vendor/products/new">
                  <PackagePlus className="h-4 w-4" /> Add your first product
                </Button>
              )
            }
            className="card"
          />
        ) : (
          <>
            {/* Desktop table */}
            <div className="card hidden overflow-hidden md:block">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                      <th className="px-5 py-3 font-semibold">Product</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Moderation</th>
                      <th className="px-4 py-3 text-right font-semibold">Price</th>
                      <th className="px-4 py-3 text-right font-semibold">Available</th>
                      <th className="px-4 py-3 text-right font-semibold">Sold</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {products.map((product) => (
                      <tr key={product.id} className="align-middle transition-colors hover:bg-ivory/40" data-testid="vendor-product-row">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-sand">
                              <SafeImage src={product.image} alt="" className="h-full w-full object-cover" />
                            </div>
                            <div className="min-w-0">
                              <Link to={`/vendor/products/${product.id}`} className="line-clamp-1 font-semibold text-forest-950 hover:text-forest-700">
                                {product.name}
                              </Link>
                              <p className="mt-0.5 text-xs text-muted">
                                {product.category?.name || 'Uncategorised'} · {product.skuCount} variant{product.skuCount === 1 ? '' : 's'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge meta={statusOf('product', product.status)} />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge meta={statusOf('moderation', product.moderationStatus)} />
                            {product.moderationNote && ['flagged', 'removed'].includes(product.moderationStatus) && (
                              <span className="line-clamp-2 max-w-44 text-[11px] leading-snug text-clay-700">{product.moderationNote}</span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-medium text-forest-950">
                          {product.minPrice === product.maxPrice ? inr(product.minPrice) : `${inr(product.minPrice)} – ${inr(product.maxPrice)}`}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <span className={product.totalStock <= 0 ? 'font-semibold text-red-600' : 'text-ink/80'}>{product.totalStock}</span>
                        </td>
                        <td className="px-4 py-3.5 text-right text-ink/75">{product.soldCount}</td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            {product.status === 'published' && product.moderationStatus === 'approved' && (
                              <Link
                                to={`/products/${product.slug}`}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-sand hover:text-ink"
                                title="View on storefront"
                                aria-label={`View ${product.name} on storefront`}
                              >
                                <ExternalLink className="h-4 w-4" />
                              </Link>
                            )}
                            <Button as={Link} to={`/vendor/products/${product.id}`} variant="secondary" size="xs">
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </Button>
                            <button
                              type="button"
                              onClick={() => removeProduct(product)}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700"
                              title="Delete product"
                              aria-label={`Delete ${product.name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile cards */}
            <div className="space-y-3 md:hidden">
              {products.map((product) => (
                <article key={product.id} className="card p-4" data-testid="vendor-product-card">
                  <div className="flex gap-3">
                    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-sand">
                      <SafeImage src={product.image} alt="" className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link to={`/vendor/products/${product.id}`} className="line-clamp-2 font-semibold text-forest-950">
                        {product.name}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted">
                        {product.category?.name || 'Uncategorised'} · {product.skuCount} variant{product.skuCount === 1 ? '' : 's'}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <StatusBadge meta={statusOf('product', product.status)} />
                        <StatusBadge meta={statusOf('moderation', product.moderationStatus)} />
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-line/70 pt-3 text-sm">
                    <span className="font-semibold text-forest-950">
                      {product.minPrice === product.maxPrice ? inr(product.minPrice) : `${inr(product.minPrice)} – ${inr(product.maxPrice)}`}
                    </span>
                    <span className={product.totalStock <= 0 ? 'text-xs font-semibold text-red-600' : 'text-xs text-muted'}>{product.totalStock} available</span>
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <Button as={Link} to={`/vendor/products/${product.id}`} variant="secondary" size="sm">
                      <Pencil className="h-3.5 w-3.5" /> Edit product
                    </Button>
                    <Button variant="ghost" size="sm" className="text-red-700" onClick={() => removeProduct(product)}>
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </Button>
                  </div>
                </article>
              ))}
            </div>
            <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
          </>
        )}
      </div>
    </div>
  );
}
