import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeIndianRupee,
  Boxes,
  MessageSquareWarning,
  RefreshCcw,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  TrendingUp,
  Users,
} from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, inr, statusOf } from '../../lib/format';
import { Button, EmptyState, ErrorState, PageLoader, Pill, StatCard, StatusBadge } from '../../components/ui';
import SalesChart from '../../components/charts';

const RANGES = [7, 30, 90, 180];

const ATTENTION = [
  { key: 'pendingVendors', label: 'Vendor applications', to: '/admin/vendor-applications', icon: Store, hint: 'Waiting for review' },
  { key: 'pendingProducts', label: 'Products to moderate', to: '/admin/products?moderationStatus=pending', icon: ShieldCheck, hint: 'Submitted for approval' },
  { key: 'pendingReviews', label: 'Reviews to moderate', to: '/admin/reviews?status=pending', icon: Star, hint: 'Awaiting publication' },
  { key: 'pendingRefunds', label: 'Refund requests', to: '/admin/refunds?status=requested', icon: RotateCcw, hint: 'Need a decision' },
  { key: 'openDisputes', label: 'Open disputes', to: '/admin/disputes?status=open', icon: MessageSquareWarning, hint: 'Customer issues' },
  { key: 'lowStockItems', label: 'Low-stock variants', to: '/admin/vendors', icon: Boxes, hint: 'Across all vendors' },
];

export default function AdminOverviewPage() {
  const [days, setDays] = useState(30);
  const { data: analytics, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin-analytics', days],
    queryFn: async () => unwrap(await api.get('/admin/analytics', { params: { days } })).analytics,
  });

  if (isLoading) return <PageLoader label="Loading marketplace analytics…" />;
  if (error) return <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />;
  if (!analytics) return null;

  const { summary, counts, dailySales = [], topVendors = [], topProducts = [], recentOrders = [] } = analytics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Admin console</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Marketplace overview</h1>
          <p className="mt-1.5 text-sm text-muted">Revenue, operations and everything waiting on a moderator’s decision.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1.5" role="group" aria-label="Analytics period">
            {RANGES.map((range) => (
              <Pill key={range} active={days === range} onClick={() => setDays(range)}>
                {range} days
              </Pill>
            ))}
          </div>
          <Button variant="secondary" size="icon" onClick={() => refetch()} aria-label="Refresh analytics" title="Refresh">
            <RefreshCcw className={clsx('h-4 w-4', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Gross merchandise value" value={inr(summary.gmv)} hint={`${summary.paidOrders} paid orders · AOV ${inr(summary.averageOrderValue)}`} icon={ShoppingBag} tone="forest" />
        <StatCard label="Platform revenue" value={inr(summary.platformRevenue)} hint={`Active commission · net order value ${inr(summary.netRevenue)}`} icon={BadgeIndianRupee} />
        <StatCard label="Units sold" value={summary.unitsSold} hint={`${summary.totalOrders} orders placed all-time`} icon={TrendingUp} />
        <StatCard label="Refunded" value={inr(summary.refundedTotal)} hint={`${summary.customers} customers · ${summary.activeVendors} active vendors`} icon={RotateCcw} tone={summary.refundedTotal > 0 ? 'clay' : 'default'} />
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-2xl text-forest-950">Needs attention</h2>
          <span className="text-xs text-muted">Jump straight into the queue</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {ATTENTION.map((item) => {
            const count = counts?.[item.key] ?? 0;
            return (
              <Link
                key={item.key}
                to={item.to}
                className={clsx(
                  'group flex items-center gap-3.5 rounded-2xl border p-4 shadow-soft transition-all',
                  count > 0 ? 'border-clay-200 bg-clay-50/60 hover:border-clay-300 hover:bg-clay-50' : 'border-line bg-cream hover:border-forest-900/25',
                )}
              >
                <span className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', count > 0 ? 'bg-clay-500 text-white' : 'bg-forest-50 text-forest-700')}>
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-forest-950">{item.label}</p>
                  <p className="text-xs text-muted">{count > 0 ? `${count} ${item.hint.toLowerCase()}` : 'All caught up'}</p>
                </div>
                <span className={clsx('font-display text-3xl leading-none', count > 0 ? 'text-clay-700' : 'text-forest-900/25')}>{count}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-2xl text-forest-950">GMV · last {analytics.periodDays} days</h2>
              <p className="mt-1 text-xs text-muted">Paid order value including GST and shipping, by day (UTC).</p>
            </div>
            <div className="text-right">
              <p className="label-caps text-muted">Period GMV</p>
              <p className="font-display text-2xl text-forest-950">{inr(dailySales.reduce((sum, d) => sum + d.revenue, 0))}</p>
            </div>
          </div>
          <div className="mt-4">
            <SalesChart data={dailySales} height={280} accent="#b8562f" />
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-line/70 px-5 py-4">
            <h2 className="text-2xl text-forest-950">Top vendors</h2>
            <p className="mt-0.5 text-xs text-muted">By active shipment revenue</p>
          </div>
          {topVendors.length === 0 ? (
            <EmptyState icon={Store} title="No vendor sales yet" description="Vendor revenue rankings appear as soon as orders are paid." />
          ) : (
            <ol className="divide-y divide-line/70">
              {topVendors.map((vendor, index) => (
                <li key={vendor.vendorId} className="flex items-center gap-3.5 px-5 py-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-forest-50 text-xs font-bold text-forest-800">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-forest-950">{vendor.vendorName}</p>
                    <p className="text-xs text-muted">
                      {vendor.orders} order{vendor.orders === 1 ? '' : 's'} · commission {inr(vendor.commission)}
                    </p>
                  </div>
                  <p className="font-semibold text-forest-950">{inr(vendor.revenue)}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
            <h2 className="text-2xl text-forest-950">Top products</h2>
            <span className="text-xs text-muted">By revenue</span>
          </div>
          {topProducts.length === 0 ? (
            <EmptyState icon={Boxes} title="No product sales yet" description="Best sellers across the marketplace will be listed here." />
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
            <h2 className="text-2xl text-forest-950">Recent orders</h2>
            <Button as={Link} to="/admin/orders" variant="ghost" size="xs">
              View all
            </Button>
          </div>
          {recentOrders.length === 0 ? (
            <EmptyState icon={ShoppingBag} title="No orders yet" description="Orders from every vendor will show up here as customers check out." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                    <th className="px-5 py-2.5 font-semibold">Order</th>
                    <th className="px-4 py-2.5 font-semibold">Customer</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-5 py-2.5 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {recentOrders.map((order) => (
                    <tr key={order.id} className="transition-colors hover:bg-ivory/50">
                      <td className="px-5 py-3">
                        <Link to={`/admin/orders/${order.id}`} className="font-mono text-xs font-semibold text-forest-900 underline-offset-2 hover:underline">
                          {order.orderNumber}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-muted">{formatDate(order.createdAt)}</p>
                      </td>
                      <td className="px-4 py-3 text-ink/80">{order.customerName}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge meta={statusOf('order', order.status)} />
                          <StatusBadge meta={statusOf('payment', order.paymentStatus)} />
                        </div>
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-forest-950">{inr(order.grandTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div className="flex flex-wrap gap-3">
        <Button as={Link} to="/admin/orders" variant="secondary" size="sm">
          All orders <ArrowRight className="h-3.5 w-3.5" />
        </Button>
        <Button as={Link} to="/admin/users" variant="secondary" size="sm">
          <Users className="h-3.5 w-3.5" /> Manage users
        </Button>
        <Button as={Link} to="/admin/coupons" variant="secondary" size="sm">
          Coupons & promotions
        </Button>
      </div>
    </div>
  );
}
