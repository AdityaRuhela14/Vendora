import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, PackageSearch, Store } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { formatDate, inr } from '../lib/format';
import { Badge, Button, EmptyState, ErrorState, PageLoader, Pagination, SafeImage, StatusBadge, Tabs } from '../components/ui';
import { statusOf } from '../lib/format';

const TABS = [
  { value: '', label: 'All orders' },
  { value: 'pending_payment', label: 'Awaiting payment' },
  { value: 'placed', label: 'Placed' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function OrderCard({ order }) {
  const items = order.groups.flatMap((g) => g.items || []);
  return (
    <article className="card overflow-hidden" data-testid="order-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-ivory/60 px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <div>
            <p className="label-caps text-[10px] text-muted">Order</p>
            <p className="font-mono text-sm font-semibold text-forest-950">{order.orderNumber}</p>
          </div>
          <div>
            <p className="label-caps text-[10px] text-muted">Placed</p>
            <p className="text-sm text-ink/80">{formatDate(order.createdAt)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <StatusBadge meta={statusOf('order', order.status)} />
            <StatusBadge meta={statusOf('payment', order.paymentStatus)} />
          </div>
        </div>
        <div className="text-right">
          <p className="label-caps text-[10px] text-muted">Total</p>
          <p className="font-display text-2xl leading-none text-forest-950">{inr(order.grandTotal)}</p>
        </div>
      </div>

      <div className="px-5 py-4">
        <div className="flex flex-wrap gap-3">
          {items.slice(0, 5).map((item) => (
            <div key={item.id} className="flex items-center gap-2.5 rounded-2xl border border-line/70 bg-cream px-2.5 py-2">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-sand">
                <SafeImage src={item.image} alt={item.productName} className="h-full w-full object-cover" />
              </div>
              <div className="max-w-44">
                <p className="truncate text-xs font-semibold text-forest-950">{item.productName}</p>
                <p className="truncate text-[11px] text-muted">
                  {item.skuTitle} · Qty {item.quantity}
                </p>
              </div>
            </div>
          ))}
          {items.length > 5 && <span className="self-center text-xs text-muted">+{items.length - 5} more</span>}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3.5">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {order.groups.map((group) => (
              <span key={group.id} className="inline-flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5" /> {group.vendorName}
                <Badge tone={statusOf('order', group.status).tone}>{statusOf('order', group.status).label}</Badge>
              </span>
            ))}
          </div>
          <Button as={Link} to={`/orders/${order.id}`} variant={order.status === 'pending_payment' ? 'accent' : 'secondary'} size="sm">
            {order.status === 'pending_payment' ? 'Complete payment' : 'View order'} <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </article>
  );
}

export default function OrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileTab, setMobileTab] = useState('');
  const status = searchParams.get('status') || '';
  const page = Number(searchParams.get('page') || 1);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['orders', status, page],
    queryFn: async () =>
      unwrap(
        await api.get('/orders', {
          params: { page, limit: 8, ...(status ? { status } : {}) },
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

  const orders = data?.orders || [];
  const tabs = status && !TABS.some((t) => t.value === status) ? [...TABS, { value: status, label: status.replace(/_/g, ' ') }] : TABS;

  return (
    <div className="container-page max-w-5xl py-8 lg:py-12">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps mb-2 text-clay-600">Your purchases</p>
          <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">My orders</h1>
          <p className="mt-2 text-sm text-muted">Track shipments, complete pending payments, download invoices and request help.</p>
        </div>
        <Button as={Link} to="/account" variant="ghost" size="sm">
          ← Back to account
        </Button>
      </div>

      <div className="hidden sm:block">
        <Tabs items={tabs} value={status} onChange={setStatus} />
      </div>
      <div className="sm:hidden">
        <label htmlFor="order-status" className="sr-only">
          Filter orders by status
        </label>
        <select
          id="order-status"
          value={status}
          onChange={(event) => {
            setMobileTab(event.target.value);
            setStatus(event.target.value);
          }}
          className="input-base h-10"
        >
          {(mobileTab && !tabs.some((t) => t.value === mobileTab) ? [...tabs, { value: mobileTab, label: mobileTab }] : tabs).map((tab) => (
            <option key={tab.value} value={tab.value}>
              {tab.label}
            </option>
          ))}
        </select>
      </div>

      <div className={`mt-6 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Fetching your orders…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={PackageSearch}
            title={status ? 'No orders with that status' : 'You haven’t placed an order yet'}
            description={
              status
                ? 'Try another status filter, or view all of your orders.'
                : 'When you check out, your orders and live fulfilment updates will appear here.'
            }
            action={
              status ? (
                <Button variant="secondary" onClick={() => setStatus('')}>
                  View all orders
                </Button>
              ) : (
                <Button as={Link} to="/products">
                  Start exploring
                </Button>
              )
            }
            className="card"
          />
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <OrderCard key={order.id} order={order} />
            ))}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={setPage} className="mt-8" />
      </div>
    </div>
  );
}
