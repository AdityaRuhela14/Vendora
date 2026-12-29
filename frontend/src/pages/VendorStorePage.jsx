import { useSearchParams, useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BadgeCheck, MapPin, PackageSearch, Store } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage, apiErrorStatus } from '../lib/api';
import { inr } from '../lib/format';
import { Button, EmptyState, ErrorState, Pagination, Pill, Select, Skeleton, StarRating } from '../components/ui';
import ProductCard from '../components/ProductCard';

export default function VendorStorePage() {
  const { slug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || 1);
  const sort = searchParams.get('sort') || 'newest';
  const inStock = searchParams.get('inStock') === 'true';

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['vendor-store', slug, page, sort, inStock],
    queryFn: async () =>
      unwrap(
        await api.get(`/vendors/${slug}`, {
          params: { page, limit: 12, sort, ...(inStock ? { inStock: 'true' } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
    retry: (count, err) => apiErrorStatus(err) !== 404 && count < 1,
  });

  const setParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (value === '' || value === null || value === undefined || value === false) next.delete(key);
    else next.set(key, String(value));
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };

  if (isLoading) {
    return (
      <div className="container-page py-8">
        <Skeleton className="h-52 rounded-[2rem]" />
        <div className="mt-8 grid grid-cols-2 gap-6 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data?.vendor) {
    return (
      <div className="container-page py-16">
        {apiErrorStatus(error) === 404 ? (
          <EmptyState
            icon={Store}
            title="We couldn’t find that storefront"
            description="The maker may have closed up shop or the link may be mistyped."
            action={
              <Button as={Link} to="/vendors">
                Browse all makers
              </Button>
            }
            className="card"
          />
        ) : (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        )}
      </div>
    );
  }

  const { vendor, products, pagination } = data;

  return (
    <div className="container-page py-6 lg:py-10">
      <div className="relative overflow-hidden rounded-[2rem] border border-line bg-sand shadow-soft">
        <div className="h-44 w-full sm:h-60">
          {vendor.bannerUrl ? (
            <img src={vendor.bannerUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="h-full w-full bg-linear-to-br from-forest-700 via-forest-900 to-forest-950" />
          )}
        </div>
        <div className="relative px-5 pb-6 sm:px-8">
          <div className="-mt-12 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-3xl border-4 border-cream bg-forest-900 font-display text-3xl font-semibold text-ivory shadow-lift">
                {vendor.logoUrl ? <img src={vendor.logoUrl} alt="" className="h-full w-full object-cover" /> : vendor.businessName.slice(0, 1)}
              </div>
              <div className="pb-1">
                <h1 className="text-3xl leading-tight text-forest-950 sm:text-4xl">{vendor.businessName}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                  <span className="inline-flex items-center gap-1 font-semibold text-forest-700">
                    <BadgeCheck className="h-3.5 w-3.5" /> Verified maker
                  </span>
                  <span>Joined {new Date(vendor.createdAt).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</span>
                </p>
              </div>
            </div>
            <div className="flex gap-6 pb-1 text-center sm:text-right">
              <div>
                <p className="font-display text-2xl text-forest-950">{vendor.productCount}</p>
                <p className="label-caps text-[10px] text-muted">Pieces</p>
              </div>
              <div>
                <p className="font-display text-2xl text-forest-950">{vendor.soldCount}</p>
                <p className="label-caps text-[10px] text-muted">Sold</p>
              </div>
              <div>
                <p className="font-display text-2xl text-forest-950">{vendor.ratingCount > 0 ? Number(vendor.ratingAverage).toFixed(1) : '—'}</p>
                <p className="label-caps text-[10px] text-muted">Rating</p>
              </div>
            </div>
          </div>
          <p className="mt-5 max-w-3xl whitespace-pre-line text-[15px] leading-relaxed text-ink/80">{vendor.description}</p>
          {vendor.ratingCount > 0 && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted">
              <StarRating value={vendor.ratingAverage} showValue count={vendor.ratingCount} />
              <span>across listed pieces</span>
            </div>
          )}
        </div>
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="label-caps text-clay-600">Shop the studio</p>
          <h2 className="mt-1 text-2xl text-forest-950">
            {pagination.total} {pagination.total === 1 ? 'piece' : 'pieces'}
            {vendor.startingPrice ? <span className="ml-2 font-sans text-sm font-normal text-muted">from {inr(vendor.startingPrice)}</span> : null}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <Pill active={inStock} onClick={() => setParam('inStock', inStock ? '' : 'true')}>
            In stock only
          </Pill>
          <Select value={sort} onChange={(event) => setParam('sort', event.target.value)} className="h-9 w-44 rounded-full py-1 text-[13px]" aria-label="Sort products">
            <option value="newest">Newest</option>
            <option value="popular">Most popular</option>
            <option value="rating">Top rated</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </Select>
        </div>
      </div>

      <div className={clsx('mt-6 transition-opacity', isFetching && 'opacity-60')}>
        {products.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title="Nothing here just yet"
            description={inStock ? 'No in-stock pieces right now — try clearing the stock filter.' : 'This maker is preparing their first collection.'}
            className="card mt-2"
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            <Pagination page={pagination.page} totalPages={pagination.totalPages} onChange={(next) => setParam('page', next)} className="mt-12" />
          </>
        )}
      </div>

      {vendor.address?.city && (
        <p className="mt-10 inline-flex items-center gap-1.5 text-xs text-muted">
          <MapPin className="h-3.5 w-3.5" /> Dispatches from {vendor.address.city}, {vendor.address.state}
        </p>
      )}
    </div>
  );
}
