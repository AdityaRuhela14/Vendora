import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { useCategories } from '../lib/hooks';
import { Button, EmptyState, ErrorState, Field, Input, Pagination, Pill, Select } from '../components/ui';
import ProductCard, { ProductGridSkeleton } from '../components/ProductCard';

const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'relevance', label: 'Best match' },
  { value: 'popular', label: 'Most popular' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'rating', label: 'Top rated' },
];

const PARAM_KEYS = ['search', 'category', 'vendor', 'minPrice', 'maxPrice', 'minRating', 'inStock', 'sort', 'page'];

export default function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);

  const params = useMemo(() => {
    const out = {};
    for (const key of PARAM_KEYS) {
      const value = searchParams.get(key);
      if (value !== null && value !== '') out[key] = value;
    }
    return out;
  }, [searchParams]);

  const queryParams = useMemo(() => {
    const q = { ...params };
    if (q.inStock) q.inStock = 'true';
    return q;
  }, [params]);

  const { data: categories = [] } = useCategories();
  const { data: vendorOptions = [] } = useQuery({
    queryKey: ['vendor-options'],
    queryFn: async () => unwrap(await api.get('/vendors', { params: { limit: 48, sort: 'name' } })).vendors,
    staleTime: 300000,
  });

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['products', queryParams],
    queryFn: async () => unwrap(await api.get('/products', { params: queryParams })),
    placeholderData: (previous) => previous,
  });

  const products = data?.products || [];
  const total = data?.total || 0;
  const page = Number(params.page || 1);
  const totalPages = data?.totalPages || 0;

  const update = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || value === false) next.delete(key);
      else next.set(key, String(value));
    }
    if (!('page' in patch)) next.delete('page');
    setSearchParams(next, { replace: false });
  };

  const clearAll = () => setSearchParams(new URLSearchParams());

  const activeChips = Object.entries(params).filter(([key]) => !['page', 'sort'].includes(key));
  const sortKey = `${params.category || ''}|${params.vendor || ''}|${params.minPrice || ''}|${params.maxPrice || ''}|${params.page || ''}|${categories.length}`;

  const filterPanel = (
    <div className="space-y-5">
      <form
        key={`price-${sortKey}`}
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          update({ minPrice: String(form.get('minPrice') || '').trim(), maxPrice: String(form.get('maxPrice') || '').trim() });
        }}
        className="space-y-3"
      >
        <p className="field-label">Price range (₹)</p>
        <div className="grid grid-cols-2 gap-2">
          <Input name="minPrice" type="number" min="0" inputMode="numeric" placeholder="Min" defaultValue={params.minPrice || ''} aria-label="Minimum price in rupees" />
          <Input name="maxPrice" type="number" min="0" inputMode="numeric" placeholder="Max" defaultValue={params.maxPrice || ''} aria-label="Maximum price in rupees" />
        </div>
        <Button type="submit" variant="secondary" size="sm" className="w-full">
          Apply price range
        </Button>
      </form>

      <Field label="Category" htmlFor="filter-category">
        <Select id="filter-category" value={params.category || ''} onChange={(event) => update({ category: event.target.value })}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name} ({c.productCount})
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Maker" htmlFor="filter-vendor">
        <Select id="filter-vendor" value={params.vendor || ''} onChange={(event) => update({ vendor: event.target.value })}>
          <option value="">All makers</option>
          {vendorOptions.map((v) => (
            <option key={v.id} value={v.slug}>
              {v.businessName}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="Customer rating" htmlFor="filter-rating">
        <Select id="filter-rating" value={params.minRating || ''} onChange={(event) => update({ minRating: event.target.value })}>
          <option value="">Any rating</option>
          <option value="4">4★ &amp; above</option>
          <option value="3">3★ &amp; above</option>
          <option value="2">2★ &amp; above</option>
        </Select>
      </Field>

      <div>
        <p className="field-label">Availability</p>
        <Pill active={Boolean(params.inStock)} onClick={() => update({ inStock: params.inStock ? '' : 'true' })} className="w-full justify-center">
          In stock only
        </Pill>
      </div>

      <Button variant="ghost" size="sm" onClick={clearAll} className="w-full">
        <RotateCcw className="h-3.5 w-3.5" /> Reset all filters
      </Button>
    </div>
  );

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="label-caps mb-2 text-clay-600">The collection</p>
          <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">
            {params.search ? (
              <>
                Results for <span className="italic text-clay-600">“{params.search}”</span>
              </>
            ) : (
              'Shop all pieces'
            )}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {isLoading ? 'Finding pieces…' : `${total} ${total === 1 ? 'piece' : 'pieces'} from independent makers`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setShowFilters((open) => !open)} aria-expanded={showFilters}>
            <SlidersHorizontal className="h-3.5 w-3.5" /> Filters {activeChips.length > 0 && `(${activeChips.length})`}
          </Button>
          <label htmlFor="sort" className="sr-only">
            Sort products
          </label>
          <Select id="sort" value={params.sort || 'newest'} onChange={(event) => update({ sort: event.target.value })} className="h-9 w-52 rounded-full py-1 text-[13px]">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {activeChips.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          {activeChips.map(([key, value]) => {
            let label = `${key}: ${value}`;
            if (key === 'search') label = `Search: “${value}”`;
            if (key === 'category') label = `Category: ${categories.find((c) => c.slug === value)?.name || value}`;
            if (key === 'vendor') label = `Maker: ${vendorOptions.find((v) => v.slug === value)?.businessName || value}`;
            if (key === 'minPrice') label = `Min ₹${value}`;
            if (key === 'maxPrice') label = `Max ₹${value}`;
            if (key === 'minRating') label = `${value}★ & above`;
            if (key === 'inStock') label = 'In stock only';
            return (
              <button
                key={key}
                type="button"
                onClick={() => update({ [key]: '' })}
                className="inline-flex items-center gap-1.5 rounded-full border border-forest-100 bg-forest-50 px-3 py-1.5 text-xs font-semibold text-forest-800 transition-colors hover:bg-forest-100"
              >
                {label} <X className="h-3 w-3" />
              </button>
            );
          })}
          <button type="button" onClick={clearAll} className="text-xs font-semibold text-clay-700 underline-offset-2 hover:underline">
            Clear all
          </button>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-[248px_1fr]">
        <aside className="hidden lg:block">
          <div className="card sticky top-24 p-5">
            <h2 className="mb-4 flex items-center gap-2 font-display text-xl text-forest-950">
              <SlidersHorizontal className="h-4 w-4 text-clay-600" /> Refine
            </h2>
            {filterPanel}
          </div>
        </aside>

        {showFilters && (
          <div className="card p-5 lg:hidden">
            <h2 className="mb-4 font-display text-xl text-forest-950">Refine results</h2>
            {filterPanel}
          </div>
        )}

        <section aria-busy={isFetching || undefined}>
          {error ? (
            <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
          ) : isLoading ? (
            <ProductGridSkeleton count={9} />
          ) : products.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No pieces match those filters"
              description="Try widening your price range, clearing a filter, or searching for a different material or craft."
              action={
                <Button variant="secondary" onClick={clearAll}>
                  <RotateCcw className="h-4 w-4" /> Reset filters
                </Button>
              }
              className="card"
            />
          ) : (
            <>
              <div className={`grid grid-cols-2 gap-x-4 gap-y-10 transition-opacity sm:gap-x-6 md:grid-cols-3 ${isFetching ? 'opacity-60' : 'opacity-100'}`}>
                {products.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
              <Pagination page={page} totalPages={totalPages} onChange={(next) => update({ page: next })} className="mt-12" />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
