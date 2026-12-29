import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, Search, Store } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { useCategories } from '../lib/hooks';
import { inr } from '../lib/format';
import { Button, EmptyState, ErrorState, Input, Pagination, Select, Skeleton, StarRating } from '../components/ui';

function VendorCard({ vendor }) {
  return (
    <Link to={`/vendors/${vendor.slug}`} className="group card overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-lift" data-testid="vendor-card">
      <div className="relative h-36 overflow-hidden bg-sand">
        {vendor.bannerUrl ? (
          <img src={vendor.bannerUrl} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />
        ) : (
          <div className="h-full w-full bg-linear-to-br from-forest-800 via-forest-900 to-forest-950" />
        )}
        <span className="absolute right-4 top-4 rounded-full bg-cream/95 px-2.5 py-1 text-[11px] font-semibold text-forest-900 shadow-soft">
          {vendor.productCount} {vendor.productCount === 1 ? 'piece' : 'pieces'}
        </span>
      </div>
      <div className="px-5 pb-5">
        <div className="-mt-8 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border-4 border-cream bg-forest-900 font-display text-xl font-semibold text-ivory">
          {vendor.logoUrl ? <img src={vendor.logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" /> : vendor.businessName.slice(0, 1)}
        </div>
        <div className="mt-3 flex items-start justify-between gap-3">
          <h3 className="font-display text-[22px] leading-tight text-forest-950 transition-colors group-hover:text-forest-700">{vendor.businessName}</h3>
          <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-forest-800" />
        </div>
        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-muted">{vendor.description}</p>
        <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3">
          {vendor.ratingCount > 0 ? (
            <StarRating value={vendor.ratingAverage} showValue count={vendor.ratingCount} />
          ) : (
            <span className="text-xs text-muted">New maker</span>
          )}
          <span className="text-xs font-semibold text-forest-900">From {inr(vendor.startingPrice)}</span>
        </div>
      </div>
    </Link>
  );
}

export default function VendorsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [term, setTerm] = useState(searchParams.get('search') || '');
  const { data: categories = [] } = useCategories();

  const params = useMemo(() => {
    const out = {};
    for (const key of ['search', 'category', 'sort', 'page']) {
      const value = searchParams.get(key);
      if (value) out[key] = value;
    }
    if (!out.sort) out.sort = 'rating';
    return out;
  }, [searchParams]);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['vendors', params],
    queryFn: async () => unwrap(await api.get('/vendors', { params: { ...params, limit: 12 } })),
    placeholderData: (previous) => previous,
  });

  const update = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (!value) next.delete(key);
      else next.set(key, String(value));
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next);
  };

  const vendors = data?.vendors || [];

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="max-w-2xl">
        <p className="label-caps mb-2 text-clay-600">Meet the makers</p>
        <h1 className="text-4xl leading-[1.05] text-forest-950 sm:text-5xl">
          Independent studios worth <span className="italic text-clay-600">knowing</span>
        </h1>
        <p className="mt-4 text-[15.5px] leading-relaxed text-muted">
          Every maker on Vendora is reviewed and approved by our team. Browse their storefronts, read their stories and shop
          directly from the people who make the pieces.
        </p>
      </div>

      <form
        className="mt-8 flex flex-col gap-3 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          update({ search: term.trim() });
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <Input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Search makers by name or craft…" className="h-11 rounded-full pl-10" aria-label="Search makers" />
        </div>
        <Select value={params.category || ''} onChange={(event) => update({ category: event.target.value })} className="h-11 rounded-full sm:w-52" aria-label="Filter by category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select value={params.sort} onChange={(event) => update({ sort: event.target.value })} className="h-11 rounded-full sm:w-48" aria-label="Sort makers">
          <option value="rating">Top rated</option>
          <option value="newest">Newest</option>
          <option value="name">Name A–Z</option>
        </Select>
        <Button type="submit" size="md" className="sm:px-6">
          Search
        </Button>
      </form>

      <div className="mt-8" aria-busy={isFetching || undefined}>
        {error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : isLoading ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-80 rounded-3xl" />
            ))}
          </div>
        ) : vendors.length === 0 ? (
          <EmptyState
            icon={Store}
            title="No makers match that search"
            description="Try a different craft or clear the category filter to see everyone."
            action={
              <Button variant="secondary" onClick={() => setSearchParams(new URLSearchParams())}>
                Show all makers
              </Button>
            }
            className="card"
          />
        ) : (
          <>
            <p className="mb-5 text-sm text-muted">
              {data.total} {data.total === 1 ? 'maker' : 'makers'} found
            </p>
            <div className={`grid gap-5 transition-opacity sm:grid-cols-2 lg:grid-cols-3 ${isFetching ? 'opacity-60' : ''}`}>
              {vendors.map((vendor) => (
                <VendorCard key={vendor.id} vendor={vendor} />
              ))}
            </div>
            <Pagination page={Number(params.page || 1)} totalPages={data.totalPages} onChange={(next) => update({ page: next })} className="mt-10" />
          </>
        )}
      </div>
    </div>
  );
}
