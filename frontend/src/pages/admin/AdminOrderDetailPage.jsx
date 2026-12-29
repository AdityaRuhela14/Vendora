import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CreditCard, MapPin, MessageSquareWarning, RotateCcw, Truck, UserRound } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime, inr, refundReasonLabel, statusOf } from '../../lib/format';
import { Button, ErrorState, Notice, PageLoader, SafeImage, StatusBadge } from '../../components/ui';

export default function AdminOrderDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-order', id],
    queryFn: async () => unwrap(await api.get(`/admin/orders/${id}`)),
  });

  if (isLoading) return <PageLoader label="Loading order…" />;
  if (error || !data?.order) {
    return (
      <div className="mx-auto max-w-2xl">
        <ErrorState error={apiErrorMessage(error, 'We couldn’t find that order.')} onRetry={refetch} />
        <div className="mt-5 text-center">
          <Button as={Link} to="/admin/orders" variant="secondary">
            <ArrowLeft className="h-4 w-4" /> Back to orders
          </Button>
        </div>
      </div>
    );
  }

  const { order, customer, refunds = [], disputes = [] } = data;
  const payment = order.payment;

  return (
    <div className="space-y-6">
      <Link to="/admin/orders" className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 underline-offset-2 hover:underline">
        <ArrowLeft className="h-4 w-4" /> All orders
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Order record</p>
          <h1 className="mt-1 font-display text-4xl leading-tight text-forest-950 sm:text-5xl">#{order.orderNumber}</h1>
          <p className="mt-2 text-sm text-muted">
            Placed {formatDateTime(order.createdAt)} · {order.totalQuantity} item{order.totalQuantity === 1 ? '' : 's'} · {order.groups.length} shipment
            {order.groups.length === 1 ? '' : 's'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <StatusBadge meta={statusOf('order', order.status)} />
            <StatusBadge meta={statusOf('payment', order.paymentStatus)} />
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-cream px-6 py-4 text-right shadow-soft">
          <p className="label-caps text-muted">Order total</p>
          <p className="mt-1 font-display text-4xl leading-none text-forest-950">{inr(order.grandTotal)}</p>
          {order.refundedTotal > 0 && <p className="mt-1.5 text-xs font-semibold text-clay-700">Refunded so far: {inr(order.refundedTotal)}</p>}
        </div>
      </div>

      {order.status === 'pending_payment' && (
        <Notice tone="warn" title="Awaiting payment">
          Stock is reserved until {formatDateTime(order.reservationExpiresAt)}. If the payment window lapses, the reservation is released automatically and the order expires.
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {order.groups.map((group) => (
            <section key={group.id} className="card overflow-hidden" data-testid="admin-order-group">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-ivory/60 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <StatusBadge meta={statusOf('order', group.status)} />
                  <Link to={`/vendors/${group.vendor}`} className="font-semibold text-forest-950">
                    {group.vendorName}
                  </Link>
                  <span className="font-mono text-[11px] text-muted">vendor {group.vendor}</span>
                </div>
                <div className="text-right">
                  <p className="label-caps text-[10px] text-muted">Shipment total</p>
                  <p className="font-display text-2xl leading-none text-forest-950">{inr(group.total)}</p>
                </div>
              </div>

              {(group.trackingNumber || group.carrier) && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line/70 bg-forest-50/60 px-5 py-3 text-xs text-forest-900">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Truck className="h-3.5 w-3.5" /> {group.carrier || 'Carrier'} · {group.trackingNumber}
                  </span>
                  {group.trackingUrl && (
                    <a href={group.trackingUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-2">
                      Tracking link
                    </a>
                  )}
                  {group.shippedAt && <span className="text-muted">Shipped {formatDateTime(group.shippedAt)}</span>}
                  {group.deliveredAt && <span className="text-forest-700">Delivered {formatDateTime(group.deliveredAt)}</span>}
                </div>
              )}

              <ul className="divide-y divide-line/70">
                {(group.items || []).map((item) => (
                  <li key={item.id} className="flex items-center gap-3 px-5 py-3.5">
                    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-sand">
                      <SafeImage src={item.image} alt={item.productName} className="h-full w-full object-cover" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link to={`/products/${item.productSlug}`} className="line-clamp-1 text-sm font-semibold text-forest-950 hover:text-forest-700">
                        {item.productName}
                      </Link>
                      <p className="truncate text-xs text-muted">
                        {item.skuTitle} · <span className="font-mono">{item.skuCode}</span> · qty {item.quantity} × {inr(item.unitPrice)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-muted">
                        Item status: {statusOf('order', item.status).label}
                        {item.refundedAmount > 0 ? ` · refunded ${inr(item.refundedAmount)}` : ''}
                        {item.reviewed ? ' · reviewed' : ''}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold text-forest-950">{inr(item.lineTotal)}</p>
                  </li>
                ))}
              </ul>

              <dl className="grid gap-x-6 gap-y-2 border-t border-line/70 bg-ivory/40 px-5 py-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Items subtotal</dt>
                  <dd className="font-medium text-ink/85">{inr(group.subtotal)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Discount</dt>
                  <dd className="font-medium text-ink/85">−{inr(group.discountTotal || 0)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">GST</dt>
                  <dd className="font-medium text-ink/85">{inr(group.taxTotal)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Shipping</dt>
                  <dd className="font-medium text-ink/85">{group.shippingTotal === 0 ? 'Free' : inr(group.shippingTotal)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Commission</dt>
                  <dd className="font-medium text-clay-700">{inr(group.commissionTotal || 0)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Vendor payout</dt>
                  <dd className="font-semibold text-forest-800">{inr(group.vendorPayout || 0)}</dd>
                </div>
              </dl>
            </section>
          ))}

          {order.statusHistory?.length > 0 && (
            <section className="card p-5 sm:p-6">
              <h2 className="text-2xl text-forest-950">Order timeline</h2>
              <ol className="mt-4 space-y-3.5">
                {[...order.statusHistory].reverse().map((entry, index) => (
                  <li key={`${entry.status}-${entry.at}-${index}`} className="flex gap-3">
                    <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${index === 0 ? 'bg-clay-500' : 'bg-forest-900/25'}`} />
                    <div>
                      <p className="text-sm font-semibold text-forest-950">
                        {statusOf('order', entry.status).label} <span className="ml-1 text-xs font-normal text-muted">{formatDateTime(entry.at)}</span>
                      </p>
                      {entry.note && <p className="mt-0.5 text-xs leading-relaxed text-ink/70">{entry.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-5">
          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
              <UserRound className="h-4.5 w-4.5 text-clay-600" /> Customer
            </h2>
            <div className="mt-3 text-sm">
              <p className="font-semibold text-forest-950">{customer?.name || order.shippingAddress?.fullName || 'Customer'}</p>
              <p className="text-xs text-muted">{customer?.email || 'No email on file'}</p>
              {customer?.phone && <p className="mt-0.5 text-xs text-muted">{customer.phone}</p>}
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge meta={statusOf('user', customer?.status || 'active')} />
                <span className="font-mono text-[10px] text-muted">id {customer?.id || order.customer}</span>
              </div>
            </div>
            <div className="mt-4 border-t border-line/70 pt-3">
              <p className="label-caps flex items-center gap-1.5 text-[10px] text-muted">
                <MapPin className="h-3 w-3" /> Shipping address
              </p>
              <address className="mt-1.5 text-sm not-italic leading-relaxed text-ink/80">
                <p className="font-semibold text-forest-950">{order.shippingAddress?.fullName}</p>
                <p>
                  {order.shippingAddress?.line1}
                  {order.shippingAddress?.line2 ? `, ${order.shippingAddress.line2}` : ''}
                </p>
                <p>
                  {order.shippingAddress?.city}, {order.shippingAddress?.state} {order.shippingAddress?.postalCode}
                </p>
                <p>{order.shippingAddress?.country}</p>
                <p className="mt-1 text-xs text-muted">Phone: {order.shippingAddress?.phone}</p>
              </address>
            </div>
          </section>

          <section className="card p-5">
            <h2 className="font-display text-2xl text-forest-950">Payment summary</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd className="font-medium text-ink">{inr(order.subtotal)}</dd>
              </div>
              {order.discountTotal > 0 && (
                <div className="flex justify-between text-forest-700">
                  <dt>Coupon {order.couponCode ? `(${order.couponCode})` : 'discount'}</dt>
                  <dd className="font-semibold">−{inr(order.discountTotal)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-muted">GST</dt>
                <dd className="font-medium text-ink">{inr(order.taxTotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Shipping</dt>
                <dd className="font-medium text-ink">{order.shippingTotal === 0 ? 'Free' : inr(order.shippingTotal)}</dd>
              </div>
              <div className="flex items-baseline justify-between border-t border-line pt-2.5">
                <dt className="font-semibold text-forest-950">Grand total</dt>
                <dd className="font-display text-2xl text-forest-950">{inr(order.grandTotal)}</dd>
              </div>
              {order.refundedTotal > 0 && (
                <div className="flex justify-between text-clay-700">
                  <dt>Refunded</dt>
                  <dd className="font-semibold">−{inr(order.refundedTotal)}</dd>
                </div>
              )}
            </dl>

            <div className="mt-4 rounded-2xl border border-line bg-ivory/60 px-4 py-3 text-xs text-muted">
              <p className="flex items-center gap-1.5 font-semibold text-forest-950">
                <CreditCard className="h-3.5 w-3.5" /> Payment record
              </p>
              {payment ? (
                <div className="mt-2 space-y-1.5">
                  <p className="flex items-center justify-between">
                    <span>Status</span>
                    <StatusBadge meta={statusOf('payment', payment.status)} />
                  </p>
                  <p>
                    Amount: <span className="font-medium text-ink/80">{inr(payment.amount)}</span> · Refunded{' '}
                    <span className="font-medium text-ink/80">{inr(payment.refundedAmount || 0)}</span>
                  </p>
                  {payment.method && (
                    <p>
                      Method: <span className="font-medium capitalize text-ink/80">{payment.method}</span>
                    </p>
                  )}
                  {payment.provider && (
                    <p>
                      Provider: <span className="font-medium text-ink/80">{payment.provider}</span>
                    </p>
                  )}
                  {payment.providerOrderId && (
                    <p className="break-all">
                      Order ref: <span className="font-mono text-ink/75">{payment.providerOrderId}</span>
                    </p>
                  )}
                  {payment.providerPaymentId && (
                    <p className="break-all">
                      Payment ref: <span className="font-mono text-ink/75">{payment.providerPaymentId}</span>
                    </p>
                  )}
                  {payment.verifiedAt && <p>Verified {formatDateTime(payment.verifiedAt)}</p>}
                  {order.paidAt && <p>Paid {formatDateTime(order.paidAt)}</p>}
                </div>
              ) : (
                <p className="mt-2">No payment record exists for this order yet.</p>
              )}
            </div>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
                <RotateCcw className="h-4.5 w-4.5 text-clay-600" /> Refunds
              </h2>
              <Button as={Link} to="/admin/refunds" variant="ghost" size="xs">
                Refund queue
              </Button>
            </div>
            {refunds.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No refunds have been requested on this order.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {refunds.map((refund) => (
                  <li key={refund.id} className="rounded-2xl border border-line bg-ivory/50 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-forest-950">{inr(refund.amount)}</span>
                      <StatusBadge meta={statusOf('refund', refund.status)} />
                    </div>
                    <p className="mt-1.5 text-ink/75">
                      {refundReasonLabel(refund.reasonCategory)} · {refund.group?.vendorName || 'Shipment'}
                      {refund.isLatePayment ? ' · late payment' : ''}
                    </p>
                    <p className="mt-1 leading-relaxed text-muted">{refund.reason}</p>
                    {refund.adminNote && <p className="mt-1.5 rounded-lg bg-cream px-2.5 py-1.5 text-ink/75">Note: {refund.adminNote}</p>}
                    {refund.failureReason && <p className="mt-1.5 text-red-700">Failure: {refund.failureReason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
                <MessageSquareWarning className="h-4.5 w-4.5 text-clay-600" /> Disputes
              </h2>
              <Button as={Link} to="/admin/disputes" variant="ghost" size="xs">
                Dispute queue
              </Button>
            </div>
            {disputes.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No disputes have been raised on this order.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {disputes.map((dispute) => (
                  <li key={dispute.id} className="rounded-2xl border border-line bg-ivory/50 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-forest-950">{dispute.subject}</span>
                      <StatusBadge meta={statusOf('dispute', dispute.status)} />
                    </div>
                    <p className="mt-1.5 leading-relaxed text-ink/75">{dispute.description}</p>
                    {dispute.resolutionNote && <p className="mt-1.5 rounded-lg bg-cream px-2.5 py-1.5 text-ink/75">Resolution: {dispute.resolutionNote}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
