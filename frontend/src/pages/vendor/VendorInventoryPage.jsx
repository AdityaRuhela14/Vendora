import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Boxes, Save } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { paiseToRupees, rupeesToPaise, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, Input, PageLoader, Pagination, SafeImage, StatusBadge } from '../../components/ui';
import SearchForm from '../../components/SearchForm';

function InventoryRow({ row, onSaved }) {
  const initialPrice = paiseToRupees(row.price);
  const [price, setPrice] = useState(initialPrice);
  const [stock, setStock] = useState(String(row.stock));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const pricePaise = rupeesToPaise(price);
  const stockNumber = Number(stock);
  const priceDirty = price !== initialPrice;
  const stockDirty = stock !== String(row.stock);
  const dirty = priceDirty || stockDirty;

  const save = async () => {
    setError('');
    if (priceDirty && (price === '' || !Number.isFinite(Number(price)) || pricePaise < 100)) {
      setError('Price must be at least ₹1');
      return;
    }
    if (stockDirty && (stock === '' || !Number.isInteger(stockNumber) || stockNumber < 0)) {
      setError('Stock must be a whole number of 0 or more');
      return;
    }
    const payload = {};
    if (priceDirty) payload.price = pricePaise;
    if (stockDirty) payload.stock = stockNumber;
    setSaving(true);
    try {
      await api.patch(`/vendor/products/${row.product}/skus/${row.id}`, payload);
      toast.success(`${row.productName} · ${row.title} updated.`);
      await onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, 'We could not update this variant.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className="align-middle transition-colors hover:bg-ivory/40" data-testid="inventory-row">
      <td className="px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-sand">
            <SafeImage src={row.image} alt="" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0">
            {row.productSlug ? (
              <Link to={`/vendor/products/${row.product}`} className="line-clamp-1 font-semibold text-forest-950 hover:text-forest-700">
                {row.productName}
              </Link>
            ) : (
              <p className="line-clamp-1 font-semibold text-forest-950">{row.productName}</p>
            )}
            <p className="mt-0.5 line-clamp-1 text-xs text-muted">
              {row.title} · <span className="font-mono">{row.code}</span>
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <StatusBadge meta={statusOf('product', row.productStatus)} />
              {!row.isActive && <Badge tone="neutral">Inactive</Badge>}
            </div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3.5">
        <div className="flex flex-col items-start gap-1">
          <Badge tone={row.available <= 0 ? 'red' : row.isLowStock ? 'clay' : 'green'}>
            {row.available <= 0 ? 'Out of stock' : row.isLowStock ? `Low · ${row.available} left` : `${row.available} available`}
          </Badge>
          <span className="text-[11px] text-muted">
            {row.reserved} reserved · alert at {row.lowStockThreshold}
          </span>
        </div>
      </td>
      <td className="px-4 py-3.5">
        <label htmlFor={`inv-stock-${row.id}`} className="sr-only">
          Stock on hand for {row.productName} {row.title}
        </label>
        <Input
          id={`inv-stock-${row.id}`}
          type="number"
          min={row.reserved}
          step="1"
          value={stock}
          onChange={(event) => setStock(event.target.value)}
          className="h-10 w-24 text-center tabular-nums"
        />
      </td>
      <td className="px-4 py-3.5">
        <label htmlFor={`inv-price-${row.id}`} className="sr-only">
          Price in rupees for {row.productName} {row.title}
        </label>
        <div className="relative w-32">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">₹</span>
          <Input
            id={`inv-price-${row.id}`}
            type="number"
            min="1"
            step="0.01"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
            className="h-10 pl-7 tabular-nums"
          />
        </div>
      </td>
      <td className="px-4 py-3.5 text-right">
        <div className="flex flex-col items-end gap-1">
          <Button size="xs" onClick={save} loading={saving} disabled={!dirty} data-testid="save-inventory">
            <Save className="h-3.5 w-3.5" /> Save
          </Button>
          {error && <span className="max-w-48 text-right text-[11px] leading-snug text-red-600">{error}</span>}
        </div>
      </td>
    </tr>
  );
}

export default function VendorInventoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();

  const lowStock = searchParams.get('lowStock') === 'true';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['vendor-inventory', { lowStock, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/vendor/inventory', {
          params: { page, limit: 12, ...(lowStock ? { lowStock: 'true' } : {}), ...(search ? { search } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || value === false || (key === 'page' && Number(value) <= 1)) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next);
  };

  const onSaved = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor-inventory'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-products'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-analytics'] }),
    ]);
  };

  const rows = data?.inventory || [];
  const filtersActive = lowStock || Boolean(search);

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Stock</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Inventory</h1>
        <p className="mt-1.5 text-sm text-muted">
          Adjust stock on hand and prices per variant. Stock held by pending checkouts is shown as reserved and can’t be overwritten.
        </p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center">
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search by product, variant title or SKU code…"
          ariaLabel="Search inventory"
          className="flex min-w-0 flex-1 gap-2"
          inputClassName=""
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => updateParams({ lowStock: !lowStock, page: 1 })}
            aria-pressed={lowStock}
            className={clsx(
              'inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[13px] font-semibold transition-colors',
              lowStock ? 'border-clay-500 bg-clay-50 text-clay-700' : 'border-line bg-cream text-ink/70 hover:border-forest-900/30 hover:text-ink',
            )}
          >
            <AlertTriangle className="h-4 w-4" /> Low stock only
          </button>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setSearchParams(new URLSearchParams())}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <div className={clsx('transition-opacity', isFetching && 'opacity-60')}>
        {isLoading ? (
          <PageLoader label="Loading inventory…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={filtersActive ? 'Nothing matches these filters' : 'No inventory yet'}
            description={
              filtersActive
                ? lowStock
                  ? 'No active variants are at or below their low-stock threshold. That’s a good thing!'
                  : 'Try a different search term or clear the low-stock filter.'
                : 'Once you add products with variants, every SKU shows up here for quick stock edits.'
            }
            action={
              filtersActive ? (
                <Button variant="secondary" onClick={() => setSearchParams(new URLSearchParams())}>
                  Clear filters
                </Button>
              ) : (
                <Button as={Link} to="/vendor/products/new">
                  Add a product
                </Button>
              )
            }
            className="card"
          />
        ) : (
          <>
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                      <th className="px-5 py-3 font-semibold">Variant</th>
                      <th className="px-4 py-3 font-semibold">Availability</th>
                      <th className="px-4 py-3 font-semibold">Stock on hand</th>
                      <th className="px-4 py-3 font-semibold">Price (₹)</th>
                      <th className="px-4 py-3 text-right font-semibold">Save</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {rows.map((row) => (
                      <InventoryRow key={`${row.id}:${row.updatedAt}`} row={row} onSaved={onSaved} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
          </>
        )}
      </div>
    </div>
  );
}
