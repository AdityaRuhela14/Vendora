import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, inr, statusOf } from '../../lib/format';
import { Button, EmptyState, ErrorState, PageLoader, Pagination, Select, StatusBadge } from '../../components/ui';
import SearchForm from '../../components/SearchForm';

const ORDER_STATUSES = ['pending_payment', 'placed', 'processing', 'partially_shipped', 'shipped', 'delivered', 'partially_refunded', 'refunded', 'cancelled', 'expired'];
const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'partially_refunded', 'refunded', 'expired', 'cancelled'];

export default function AdminOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const status = searchParams.get('status') || '';
  const paymentStatus = searchParams.get('paymentStatus') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-orders', { status, paymentStatus, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/orders', {
          params: {
            page,
            limit: 12,
            ...(status ? { status } : {}),
            ...(paymentStatus ? { paymentStatus } : {}),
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

  const orders = data?.orders || [];
  const filtersActive = Boolean(status || paymentStatus || search);

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Commerce</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Orders</h1>
        <p className="mt-1.5 text-sm text-muted">Every order across the marketplace, with payment state, per-vendor shipments, refunds and disputes.</p>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 xl:flex-row xl:items-center">
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search order number or customer name…"
          ariaLabel="Search orders"
          className="flex min-w-0 flex-1 gap-2"
          inputClassName=""
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="admin-order-status">
            Filter by order status
          </label>
          <Select id="admin-order-status" value={status} onChange={(event) => updateParams({ status: event.target.value, page: 1 })} className="h-11 w-auto">
            <option value="">Any order status</option>
            {ORDER_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusOf('order', value).label}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="admin-payment-status">
            Filter by payment status
          </label>
          <Select id="admin-payment-status" value={paymentStatus} onChange={(event) => updateParams({ paymentStatus: event.target.value, page: 1 })} className="h-11 w-auto">
            <option value="">Any payment status</option>
            {PAYMENT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {statusOf('payment', value).label}
              </option>
            ))}
          </Select>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setSearchParams(new URLSearchParams())}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading orders…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={ShoppingBag}
            title={filtersActive ? 'No orders match these filters' : 'No orders yet'}
            description={filtersActive ? 'Try clearing a filter or searching for a different order number.' : 'Customer orders will appear here as soon as checkout begins.'}
            action={
              filtersActive ? (
                <Button variant="secondary" onClick={() => setSearchParams(new URLSearchParams())}>
                  Clear filters
                </Button>
              ) : null
            }
            className="card"
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                    <th className="px-5 py-3 font-semibold">Order</th>
                    <th className="px-4 py-3 font-semibold">Customer</th>
                    <th className="px-4 py-3 font-semibold">Shipments</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Total</th>
                    <th className="px-5 py-3 text-right font-semibold" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {orders.map((order) => (
                    <tr key={order.id} className="align-top transition-colors hover:bg-ivory/40" data-testid="admin-order-row">
                      <td className="px-5 py-4">
                        <Link to={`/admin/orders/${order.id}`} className="font-mono text-[13px] font-semibold text-forest-900 underline-offset-2 hover:underline">
                          {order.orderNumber}
                        </Link>
                        <p className="mt-1 text-xs text-muted">Placed {formatDate(order.createdAt)}</p>
                        {order.paidAt && <p className="text-xs text-muted">Paid {formatDate(order.paidAt)}</p>}
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-ink/85">{order.customer?.name || 'Customer'}</p>
                        <p className="text-xs text-muted">{order.customer?.email || ''}</p>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-col gap-1">
                          {order.groups.map((group) => (
                            <span key={group.id} className="inline-flex items-center gap-1.5 text-xs text-ink/75">
                              <StatusBadge meta={statusOf('order', group.status)} />
                              <span className="max-w-40 truncate">{group.vendorName}</span>
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge meta={statusOf('order', order.status)} />
                          <StatusBadge meta={statusOf('payment', order.paymentStatus)} />
                        </div>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <p className="font-semibold text-forest-950">{inr(order.grandTotal)}</p>
                        {order.refundedTotal > 0 && <p className="mt-0.5 text-xs font-semibold text-clay-700">−{inr(order.refundedTotal)} refunded</p>}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button as={Link} to={`/admin/orders/${order.id}`} variant="secondary" size="xs">
                          Details <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>
    </div>
  );
}
