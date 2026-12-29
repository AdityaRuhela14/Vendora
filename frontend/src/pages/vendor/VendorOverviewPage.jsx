import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, Boxes, IndianRupee, PackageCheck, RefreshCcw, ShoppingBag, TrendingUp } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, inr, statusOf } from '../../lib/format';
import { Button, EmptyState, ErrorState, PageLoader, Pill, StatCard, StatusBadge } from '../../components/ui';
import SalesChart from '../../components/charts';

const RANGES = [
  { value: 7, label: '7 days' },
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
];

export default function VendorOverviewPage() {
  const [days, setDays] = useState(30);

  const { data: analytics, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['vendor-analytics', days],
    queryFn: async () => unwrap(await api.get('/vendor/analytics', { params: { days } })).analytics,
  });

  if (isLoading) return <PageLoader label="Crunching your store numbers…" />;
  if (error) return <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />;
  if (!analytics) return null;

  const { summary, dailySales = [], topProducts = [], ordersByStatus = [], lowStock = [], recentOrders = [] } = analytics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Vendor studio</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Store overview</h1>
          <p className="mt-1.5 text-sm text-muted">Live revenue, fulfilment queue and inventory health for your storefront.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5" role="group" aria-label="Analytics period">
            {RANGES.map((range) => (
              <Pill key={range.value} active={days === range.value} onClick={() => setDays(range.value)}>
                {range.label}
              </Pill>
            ))}
          </div>
          <Button variant="secondary" size="icon" onClick={() => refetch()} aria-label="Refresh analytics" title="Refresh">
            <RefreshCcw className={clsx('h-4 w-4', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Net revenue" value={inr(summary.netRevenue)} hint="Active shipments, all time" icon={IndianRupee} tone="forest" />
        <StatCard label="Your payout" value={inr(summary.vendorPayout)} hint={`After ${inr(summary.commission)} platform commission`} icon={TrendingUp} />
        <StatCard label="Paid orders" value={summary.paidOrders} hint={`${summary.unitsSold} units sold`} icon={ShoppingBag} />
        <StatCard
          label="Needs attention"
          value={summary.pendingFulfilment}
          hint={`Awaiting fulfilment · ${summary.lowStockCount} low-stock SKU${summary.lowStockCount === 1 ? '' : 's'}`}
          icon={PackageCheck}
          tone={summary.pendingFulfilment > 0 ? 'clay' : 'default'}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl text-forest-950">Revenue · last {analytics.periodDays} days</h2>
              <p className="mt-1 text-xs text-muted">Paid order value for your shipments by day (UTC).</p>
            </div>
            <div className="text-right">
              <p className="label-caps text-muted">Period revenue</p>
              <p className="font-display text-2xl text-forest-950">{inr(dailySales.reduce((sum, d) => sum + d.revenue, 0))}</p>
            </div>
          </div>
          <div className="mt-4">
            <SalesChart data={dailySales} height={270} accent="#16342b" />
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="text-2xl text-forest-950">Fulfilment breakdown</h2>
          <p className="mt-1 text-xs text-muted">Where your shipment groups stand right now.</p>
          {ordersByStatus.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">No paid orders yet — once a customer checks out, your queue lights up here.</p>
          ) : (
            <ul className="mt-5 space-y-2.5">
              {ordersByStatus.map((row) => {
                const meta = statusOf('order', row.status);
                return (
                  <li key={row.status} className="flex items-center justify-between rounded-2xl border border-line bg-ivory/60 px-4 py-3">
                    <StatusBadge meta={meta} />
                    <span className="font-display text-2xl leading-none text-forest-950">{row.count}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <Button as={Link} to="/vendor/orders" variant="secondary" size="sm" className="mt-5 w-full">
            Open order queue <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
            <h2 className="text-2xl text-forest-950">Top products</h2>
            <span className="text-xs text-muted">By revenue</span>
          </div>
          {topProducts.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title="No sales data yet"
              description="Published, approved products will show their best sellers here as orders come in."
              action={
                <Button as={Link} to="/vendor/products/new" size="sm">
                  Add a product
                </Button>
              }
            />
          ) : (
            <ol className="divide-y divide-line/70">
              {topProducts.map((product, index) => (
                <li key={String(product._id)} className="flex items-center gap-4 px-5 py-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest-50 text-xs font-bold text-forest-800">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-forest-950">{product.name}</p>
                    <p className="text-xs text-muted">{product.units} units sold</p>
                  </div>
                  <p className="font-semibold text-forest-950">{inr(product.revenue)}</p>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
            <h2 className="flex items-center gap-2 text-2xl text-forest-950">
              Low stock <AlertTriangle className="h-4 w-4 text-clay-600" aria-hidden="true" />
            </h2>
            <Button as={Link} to="/vendor/inventory?lowStock=true" variant="ghost" size="xs">
              Manage inventory
            </Button>
          </div>
          {lowStock.length === 0 ? (
            <EmptyState icon={Boxes} title="Stock levels look healthy" description="SKUs at or below their low-stock threshold will be listed here so you can restock in time." />
          ) : (
            <ul className="divide-y divide-line/70">
              {lowStock.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-3 px-5 py-3.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-forest-950">{row.productName}</p>
                    <p className="truncate text-xs text-muted">
                      {row.title} · <span className="font-mono">{row.code}</span>
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={clsx('text-sm font-bold', row.available <= 0 ? 'text-red-600' : 'text-clay-700')}>{row.available} available</p>
                    <p className="text-[11px] text-muted">Threshold {row.lowStockThreshold}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
          <h2 className="text-2xl text-forest-950">Recent orders</h2>
          <Button as={Link} to="/vendor/orders" variant="ghost" size="xs">
            View all
          </Button>
        </div>
        {recentOrders.length === 0 ? (
          <EmptyState icon={ShoppingBag} title="No orders yet" description="When a customer buys from your store, the order appears here with everything you need to fulfil it." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                  <th className="px-5 py-3 font-semibold">Order</th>
                  <th className="px-5 py-3 font-semibold">Placed</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 text-right font-semibold">Items</th>
                  <th className="px-5 py-3 text-right font-semibold">Shipment total</th>
                  <th className="px-5 py-3 text-right font-semibold">Your payout</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {recentOrders.map((order) => (
                  <tr key={order.orderId} className="transition-colors hover:bg-ivory/50">
                    <td className="px-5 py-3.5">
                      <Link to={`/vendor/orders?focus=${order.orderId}`} className="font-mono text-[13px] font-semibold text-forest-900 underline-offset-2 hover:underline">
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5 text-ink/75">{formatDate(order.createdAt)}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge meta={statusOf('order', order.status)} />
                    </td>
                    <td className="px-5 py-3.5 text-right text-ink/75">{order.itemCount}</td>
                    <td className="px-5 py-3.5 text-right font-semibold text-forest-950">{inr(order.total)}</td>
                    <td className="px-5 py-3.5 text-right text-forest-800">{inr(order.vendorPayout)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
