import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, CreditCard, MapPin, PackageCheck, RotateCcw, Truck } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, formatDateTime, inr, statusOf } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, EmptyState, ErrorState, Field, Input, Modal, Notice, PageLoader, Pagination, SafeImage, StatusBadge, Tabs, Textarea } from '../../components/ui';

const STATUS_TABS = [
  { value: '', label: 'All' },
  { value: 'placed', label: 'New' },
  { value: 'processing', label: 'Processing' },
  { value: 'shipped', label: 'Shipped' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'refunded', label: 'Refunded' },
];

const NEXT_ACTION = {
  placed: { next: 'processing', label: 'Start processing', icon: PackageCheck },
  processing: { next: 'shipped', label: 'Mark as shipped', icon: Truck },
  shipped: { next: 'delivered', label: 'Mark as delivered', icon: PackageCheck },
};

function FulfilmentModal({ target, onClose, onDone }) {
  const { order, group, action } = target;
  const [form, setForm] = useState({ carrier: group.carrier || '', trackingNumber: group.trackingNumber || '', trackingUrl: group.trackingUrl || '', note: '' });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const needsTracking = action.next === 'shipped';

  const submit = async (event) => {
    event.preventDefault();
    setServerError('');
    const nextErrors = {};
    if (needsTracking) {
      if (!form.carrier.trim()) nextErrors.carrier = 'Carrier is required when shipping';
      if (!form.trackingNumber.trim()) nextErrors.trackingNumber = 'Tracking number is required when shipping';
    }
    if (form.trackingUrl.trim() && !/^https?:\/\//i.test(form.trackingUrl.trim())) nextErrors.trackingUrl = 'Tracking URL must start with http:// or https://';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await api.patch(`/vendor/orders/${order.id}/groups/${group.id}/fulfilment`, {
        status: action.next,
        carrier: needsTracking || form.carrier.trim() ? form.carrier.trim() : '',
        trackingNumber: needsTracking || form.trackingNumber.trim() ? form.trackingNumber.trim() : '',
        trackingUrl: form.trackingUrl.trim(),
        note: form.note.trim(),
      });
      toast.success(`${order.orderNumber} · ${group.vendorName} is now ${statusOf('order', action.next).label.toLowerCase()}.`);
      await onDone();
      onClose();
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not update fulfilment. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={action.label}
      description={`${order.orderNumber} · ${group.vendorName} · ${inr(group.total)}`}
      size="md"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button size="sm" type="submit" form="fulfilment-form" loading={saving} data-testid="confirm-fulfilment">
            {action.label}
          </Button>
        </>
      }
    >
      <form id="fulfilment-form" onSubmit={submit} noValidate className="space-y-4">
        {serverError && <Notice tone="error">{serverError}</Notice>}
        {needsTracking && (
          <Notice tone="info">Customers receive tracking details as soon as you mark this shipment as shipped.</Notice>
        )}
        {needsTracking && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Carrier" htmlFor="fulfil-carrier" required error={errors.carrier}>
              <Input id="fulfil-carrier" value={form.carrier} onChange={(e) => setForm((f) => ({ ...f, carrier: e.target.value }))} maxLength={80} placeholder="e.g. Delhivery, India Post" />
            </Field>
            <Field label="Tracking number" htmlFor="fulfil-tracking" required error={errors.trackingNumber}>
              <Input id="fulfil-tracking" value={form.trackingNumber} onChange={(e) => setForm((f) => ({ ...f, trackingNumber: e.target.value }))} maxLength={120} placeholder="AWB / consignment number" />
            </Field>
            <Field label="Tracking URL" htmlFor="fulfil-url" error={errors.trackingUrl} hint="Optional. Must start with http:// or https://" className="sm:col-span-2">
              <Input id="fulfil-url" value={form.trackingUrl} onChange={(e) => setForm((f) => ({ ...f, trackingUrl: e.target.value }))} maxLength={500} placeholder="https://…" />
            </Field>
          </div>
        )}
        <Field label="Internal note / message to customer" htmlFor="fulfil-note" hint="Optional. Shown on the order timeline and included in the customer’s notification.">
          <Textarea id="fulfil-note" rows={3} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} maxLength={500} placeholder={needsTracking ? 'e.g. Packed with care, expected in 3–5 days' : 'Add a short note…'} />
        </Field>
      </form>
    </Modal>
  );
}

function VendorOrderCard({ order, onAction }) {
  return (
    <article className="card overflow-hidden" data-testid="vendor-order-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-ivory/60 px-5 py-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div>
            <p className="label-caps text-[10px] text-muted">Order</p>
            <p className="font-mono text-sm font-semibold text-forest-950">{order.orderNumber}</p>
          </div>
          <div>
            <p className="label-caps text-[10px] text-muted">Placed</p>
            <p className="text-sm text-ink/80">{formatDate(order.createdAt)}</p>
          </div>
          <div>
            <p className="label-caps text-[10px] text-muted">Payment</p>
            <StatusBadge meta={statusOf('payment', order.paymentStatus)} />
          </div>
          <div>
            <p className="label-caps text-[10px] text-muted">Your items</p>
            <p className="text-sm text-ink/80">{order.totalQuantity}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {order.openRefund && (
            <Badge tone="clay">
              <RotateCcw className="h-3 w-3" /> Refund request open
            </Badge>
          )}
          <div className="text-right">
            <p className="label-caps text-[10px] text-muted">Your shipment total</p>
            <p className="font-display text-2xl leading-none text-forest-950">{inr(order.vendorTotals?.total || 0)}</p>
          </div>
        </div>
      </div>

      <div className="space-y-4 px-5 py-4">
        {order.groups.map((group) => {
          const action = NEXT_ACTION[group.status];
          return (
            <section key={group.id} className="rounded-2xl border border-line bg-cream" data-testid="vendor-order-group">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge meta={statusOf('order', group.status)} />
                  <span className="text-xs text-muted">
                    Shipment {inr(group.total)} · items {inr(group.subtotal)} · GST {inr(group.taxTotal)} · shipping {group.shippingTotal === 0 ? 'free' : inr(group.shippingTotal)}
                    {group.discountTotal > 0 ? ` · discount −${inr(group.discountTotal)}` : ''}
                  </span>
                </div>
                {action && (
                  <Button size="sm" variant={action.next === 'shipped' ? 'primary' : 'secondary'} onClick={() => onAction(order, group, action)} data-testid={`fulfil-${action.next}`}>
                    <action.icon className="h-3.5 w-3.5" /> {action.label}
                  </Button>
                )}
              </div>

              {(group.trackingNumber || group.carrier) && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line/70 bg-forest-50/60 px-4 py-2.5 text-xs text-forest-900">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Truck className="h-3.5 w-3.5" /> {group.carrier || 'Carrier'} · {group.trackingNumber}
                  </span>
                  {group.trackingUrl && (
                    <a href={group.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                      Tracking link
                    </a>
                  )}
                  {group.shippedAt && <span className="text-muted">Shipped {formatDate(group.shippedAt)}</span>}
                  {group.deliveredAt && <span className="text-forest-700">Delivered {formatDate(group.deliveredAt)}</span>}
                </div>
              )}

              <ul className="divide-y divide-line/70">
                {(group.items || []).map((item) => (
                  <li key={item.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-sand">
                      <SafeImage src={item.image} alt={item.productName} className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-forest-950">{item.productName}</p>
                      <p className="truncate text-xs text-muted">
                        {item.skuTitle} · <span className="font-mono">{item.skuCode}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-ink/70">
                        Qty {item.quantity} × {inr(item.unitPrice)}
                        {item.refundedAmount > 0 && <span className="ml-2 font-semibold text-clay-700">Refunded {inr(item.refundedAmount)}</span>}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold text-forest-950">{inr(item.lineTotal)}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="flex flex-col gap-4 border-t border-line/70 bg-ivory/40 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-ink/75">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay-600" aria-hidden="true" />
          <div>
            <p className="font-semibold text-forest-950">{order.shippingAddress?.fullName}</p>
            <p>
              {order.shippingAddress?.line1}
              {order.shippingAddress?.line2 ? `, ${order.shippingAddress.line2}` : ''}, {order.shippingAddress?.city}, {order.shippingAddress?.state}{' '}
              {order.shippingAddress?.postalCode}
            </p>
            <p className="text-muted">Phone: {order.shippingAddress?.phone}</p>
          </div>
        </div>
        <div className="shrink-0 text-xs text-muted sm:text-right">
          <p className="flex items-center gap-1.5 sm:justify-end">
            <CreditCard className="h-3.5 w-3.5" /> Paid {order.paidAt ? formatDateTime(order.paidAt) : '—'}
          </p>
          <p className="mt-1">Payout after commission: {inr(order.vendorTotals?.vendorPayout || 0)}</p>
          <p className="mt-0.5">Commission: {inr(order.vendorTotals?.commissionTotal || 0)}</p>
        </div>
      </div>
    </article>
  );
}

export default function VendorOrdersPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const status = searchParams.get('status') || '';
  const page = Number(searchParams.get('page') || 1);
  const [target, setTarget] = useState(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['vendor-orders', { status, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/vendor/orders', {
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

  const onDone = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor-orders'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-analytics'] }),
      queryClient.invalidateQueries({ queryKey: ['unread'] }),
    ]);
  };

  const orders = data?.orders || [];

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Fulfilment</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Orders</h1>
        <p className="mt-1.5 text-sm text-muted">
          Paid orders from your store. Move each shipment from processing to shipped to delivered — customers are notified at every step.
          {data?.returnWindowDays ? ` Returns stay open for ${data.returnWindowDays} days after delivery.` : ''}
        </p>
      </div>

      <Tabs items={STATUS_TABS} value={status} onChange={setStatus} />

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading your orders…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={status ? 'No orders with that status' : 'No orders yet'}
            description={
              status
                ? 'Try another status tab to see more of your fulfilment queue.'
                : 'When a customer pays for an order containing your products, it lands here ready to process.'
            }
            action={
              status ? (
                <Button variant="secondary" onClick={() => setStatus('')}>
                  View all orders
                </Button>
              ) : null
            }
            className="card"
          />
        ) : (
          <div className="space-y-4">
            {orders.map((order) => (
              <VendorOrderCard key={order.id} order={order} onAction={(orderDoc, group, action) => setTarget({ order: orderDoc, group, action })} />
            ))}
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={setPage} className="mt-6" />
      </div>

      {target && <FulfilmentModal key={`${target.group.id}:${target.action.next}`} target={target} onClose={() => setTarget(null)} onDone={onDone} />}
    </div>
  );
}
