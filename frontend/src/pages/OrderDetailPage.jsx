import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BadgeCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  MapPin,
  MessageSquareWarning,
  Package,
  RotateCcw,
  ShieldAlert,
  Star,
  Store,
  Truck,
} from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage, apiErrorCode } from '../lib/api';
import { downloadFile } from '../lib/hooks';
import { formatDate, formatDateTime, inr, refundReasonLabel, statusOf } from '../lib/format';
import { toast } from '../store/toastStore';
import {
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  Modal,
  Notice,
  PageLoader,
  SafeImage,
  Select,
  StatusBadge,
  Textarea,
  useConfirm,
} from '../components/ui';
import PaymentPanel from '../components/PaymentPanel';

function Countdown({ to }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, new Date(to).getTime() - now);
  const minutes = Math.floor(remaining / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return (
    <span className="font-mono font-semibold tabular-nums">
      {minutes}:{String(seconds).padStart(2, '0')}
    </span>
  );
}

const REFUND_CATEGORIES = [
  { value: 'damaged', label: 'Arrived damaged or defective' },
  { value: 'wrong_item', label: 'Wrong item received' },
  { value: 'not_received', label: 'Not received' },
  { value: 'cancel', label: 'Changed my mind / no longer needed' },
  { value: 'other', label: 'Other' },
];

function GroupCard({ order, group, refunds, disputes, onRefund, onDispute, onReview }) {
  const paidStatus = ['paid', 'partially_refunded'].includes(order.paymentStatus);
  const hasOpenRefund = refunds.some((r) => r.groupId === group.id && ['requested', 'processing'].includes(r.status));
  const hasOpenDispute = disputes.some((d) => String(d.groupId) === group.id && ['open', 'under_review'].includes(d.status));
  const canRefund = paidStatus && ['placed', 'processing', 'shipped', 'delivered'].includes(group.status) && !hasOpenRefund;
  const canDispute = order.status !== 'pending_payment' && ['placed', 'processing', 'shipped', 'delivered', 'delivered'].includes(group.status) && !hasOpenDispute;
  const groupRefunds = refunds.filter((r) => r.groupId === group.id);
  const groupDisputes = disputes.filter((d) => String(d.groupId) === group.id);
  const groupMeta = statusOf('order', group.status);

  return (
    <section className="card overflow-hidden" data-testid="order-group">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 bg-ivory/60 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-forest-900 text-ivory">
            <Store className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="label-caps text-[10px] text-muted">Fulfilled by</p>
            <p className="font-semibold text-forest-950">{group.vendorName}</p>
          </div>
          <StatusBadge meta={groupMeta} />
        </div>
        <div className="text-right">
          <p className="label-caps text-[10px] text-muted">Shipment total</p>
          <p className="font-display text-2xl leading-none text-forest-950">{inr(group.total)}</p>
        </div>
      </div>

      {(group.trackingNumber || group.carrier) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line/70 bg-forest-50/60 px-5 py-3 text-xs text-forest-900">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Truck className="h-4 w-4" /> {group.carrier || 'Carrier'} · {group.trackingNumber}
          </span>
          {group.trackingUrl && (
            <a href={group.trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold underline underline-offset-2">
              Track shipment <ExternalLink className="h-3 w-3" />
            </a>
          )}
          {group.shippedAt && <span className="text-muted">Shipped {formatDate(group.shippedAt)}</span>}
          {group.deliveredAt && <span className="text-forest-700">Delivered {formatDate(group.deliveredAt)}</span>}
        </div>
      )}

      <ul className="divide-y divide-line/70">
        {(group.items || []).map((item) => {
          const canReview =
            paidStatus && ['placed', 'processing', 'shipped', 'delivered'].includes(item.status) && !item.reviewed && !item.reviewLoading;
          return (
            <li key={item.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <Link to={`/products/${item.productSlug}`} className="h-20 w-20 shrink-0 overflow-hidden rounded-2xl bg-sand">
                  <SafeImage src={item.image} alt={item.productName} className="h-full w-full object-cover" />
                </Link>
                <div className="min-w-0">
                  <Link to={`/products/${item.productSlug}`} className="font-display text-xl leading-snug text-forest-950 hover:text-forest-700">
                    {item.productName}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted">
                    {item.skuTitle} · <span className="font-mono">{item.skuCode}</span>
                  </p>
                  <p className="mt-1 text-sm text-ink/75">
                    Qty {item.quantity} × {inr(item.unitPrice)}
                  </p>
                  {item.refundedAmount > 0 && (
                    <p className="mt-1 text-xs font-semibold text-clay-700">Refunded {inr(item.refundedAmount)}</p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-row items-center justify-between gap-3 sm:flex-col sm:items-end">
                <p className="font-semibold text-forest-950">{inr(item.lineTotal)}</p>
                <div className="flex items-center gap-2">
                  {item.reviewed ? (
                    <Badge tone="green">
                      <BadgeCheck className="h-3 w-3" /> Reviewed
                    </Badge>
                  ) : (
                    canReview && (
                      <Button variant="secondary" size="xs" onClick={() => onReview(item)}>
                        <Star className="h-3.5 w-3.5" /> Write review
                      </Button>
                    )
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 bg-ivory/40 px-5 py-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
          <span>Items {inr(group.subtotal)}</span>
          {group.discountTotal > 0 && <span className="text-forest-700">Discount −{inr(group.discountTotal)}</span>}
          <span>GST {inr(group.taxTotal)}</span>
          <span>Shipping {group.shippingTotal === 0 ? 'Free' : inr(group.shippingTotal)}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRefund && (
            <Button variant="secondary" size="xs" onClick={() => onRefund(group)}>
              <RotateCcw className="h-3.5 w-3.5" /> Request refund
            </Button>
          )}
          {canDispute && (
            <Button variant="ghost" size="xs" onClick={() => onDispute(group)}>
              <MessageSquareWarning className="h-3.5 w-3.5" /> Raise a dispute
            </Button>
          )}
        </div>
      </div>

      {groupRefunds.length > 0 && (
        <div className="space-y-2 border-t border-line/70 px-5 py-3">
          {groupRefunds.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-ink/75">
                Refund request · {refundReasonLabel(r.reasonCategory)} · {inr(r.amount)}
                {r.isLatePayment && <Badge tone="amber" className="ml-1.5">Late payment</Badge>}
              </span>
              <StatusBadge meta={statusOf('refund', r.status)} />
            </div>
          ))}
        </div>
      )}
      {groupDisputes.length > 0 && (
        <div className="space-y-2 border-t border-line/70 px-5 py-3">
          {groupDisputes.map((d) => (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-ink/75">Dispute · {d.subject}</span>
              <StatusBadge meta={statusOf('dispute', d.status)} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const [payOpen, setPayOpen] = useState(false);
  const [session, setSession] = useState(null);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const [refundGroup, setRefundGroup] = useState(null);
  const [refundForm, setRefundForm] = useState({ reasonCategory: 'damaged', reason: '' });
  const [refundError, setRefundError] = useState('');
  const [refundErrors, setRefundErrors] = useState({});
  const [refundSaving, setRefundSaving] = useState(false);

  const [disputeGroup, setDisputeGroup] = useState(null);
  const [disputeForm, setDisputeForm] = useState({ subject: '', description: '' });
  const [disputeError, setDisputeError] = useState('');
  const [disputeErrors, setDisputeErrors] = useState({});
  const [disputeSaving, setDisputeSaving] = useState(false);

  const [reviewItem, setReviewItem] = useState(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, title: '', comment: '' });
  const [reviewError, setReviewError] = useState('');
  const [reviewErrors, setReviewErrors] = useState({});
  const [reviewSaving, setReviewSaving] = useState(false);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['order', id],
    queryFn: async () => unwrap(await api.get(`/orders/${id}`)),
  });

  const order = data?.order;
  const refunds = data?.refunds || [];
  const disputes = data?.disputes || [];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['order', id] });
    queryClient.invalidateQueries({ queryKey: ['orders'] });
    queryClient.invalidateQueries({ queryKey: ['unread'] });
  };

  const pending = order?.status === 'pending_payment';
  // While a payment window is open, tick once a second so the expiry notice switches
  // over the moment the reservation lapses even if no request is in flight.
  useEffect(() => {
    if (!pending) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  const handlePayNow = async () => {
    setPayError('');
    setPayBusy(true);
    try {
      const checkout = unwrap(await api.get(`/orders/${id}/payment-session`)).checkout;
      setSession(checkout);
      setPayOpen(true);
    } catch (err) {
      const code = apiErrorCode(err);
      if (code === 'RESERVATION_EXPIRED') setPayError('The payment window for this order has expired and its stock reservation was released.');
      else if (code === 'ORDER_NOT_PAYABLE') {
        setPayError('This order is no longer awaiting payment.');
        invalidate();
      } else setPayError(apiErrorMessage(err, 'We could not open the payment step. Please try again.'));
    } finally {
      setPayBusy(false);
    }
  };

  const handlePaid = (payload) => {
    setPayOpen(false);
    toast.success(payload.message || 'Payment verified — your order is confirmed.', payload.lateCapture ? 'Payment captured after expiry' : 'Order confirmed');
    invalidate();
  };

  const handleSessionExpired = () => {
    setPayOpen(false);
    setPayError('The reservation window expired and stock was released. Place a new order to buy these pieces.');
    invalidate();
  };

  const handleCancel = async () => {
    const ok = await confirm({
      title: 'Cancel this order?',
      description: 'The reserved stock will be released immediately and the order will be closed. You can always check out again.',
      confirmLabel: 'Cancel order',
      cancelLabel: 'Keep order',
      tone: 'danger',
      onConfirm: async () => {
        setCancelling(true);
        try {
          await api.post(`/orders/${id}/cancel`);
          toast.info('Order cancelled and stock released.');
          invalidate();
        } catch (err) {
          toast.error(apiErrorMessage(err));
          throw err;
        } finally {
          setCancelling(false);
        }
      },
    });
    return ok;
  };

  const handleInvoice = async () => {
    setDownloading(true);
    try {
      await downloadFile(`/orders/${id}/invoice`, `invoice-${order.orderNumber}.pdf`);
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Could not download the invoice.'));
    } finally {
      setDownloading(false);
    }
  };

  // ---- Refund ----
  const openRefund = (group) => {
    setRefundGroup(group);
    setRefundForm({ reasonCategory: 'damaged', reason: '' });
    setRefundError('');
    setRefundErrors({});
  };
  const submitRefund = async (event) => {
    event.preventDefault();
    setRefundError('');
    const errs = {};
    if (refundForm.reason.trim().length < 10) errs.reason = 'Please describe the issue in at least 10 characters';
    setRefundErrors(errs);
    if (Object.keys(errs).length) return;
    setRefundSaving(true);
    try {
      unwrap(await api.post('/refunds', { orderId: order.id, groupId: refundGroup.id, reasonCategory: refundForm.reasonCategory, reason: refundForm.reason.trim() }));
      toast.success('Refund request submitted. Our team will review it shortly.', 'Refund requested');
      setRefundGroup(null);
      invalidate();
    } catch (err) {
      setRefundError(apiErrorMessage(err, 'We could not submit that refund request.'));
    } finally {
      setRefundSaving(false);
    }
  };

  // ---- Dispute ----
  const openDispute = (group) => {
    setDisputeGroup(group);
    setDisputeForm({ subject: '', description: '' });
    setDisputeError('');
    setDisputeErrors({});
  };
  const submitDispute = async (event) => {
    event.preventDefault();
    setDisputeError('');
    const errs = {};
    if (disputeForm.subject.trim().length < 5) errs.subject = 'Subject must be at least 5 characters';
    if (disputeForm.description.trim().length < 20) errs.description = 'Please provide at least 20 characters';
    setDisputeErrors(errs);
    if (Object.keys(errs).length) return;
    setDisputeSaving(true);
    try {
      unwrap(await api.post('/disputes', { orderId: order.id, groupId: disputeGroup.id, subject: disputeForm.subject.trim(), description: disputeForm.description.trim() }));
      toast.success('Dispute opened. Our support team will review it.', 'Dispute raised');
      setDisputeGroup(null);
      invalidate();
    } catch (err) {
      setDisputeError(apiErrorMessage(err, 'We could not open that dispute.'));
    } finally {
      setDisputeSaving(false);
    }
  };

  // ---- Review ----
  const openReview = (item) => {
    setReviewItem(item);
    setReviewForm({ rating: 5, title: '', comment: '' });
    setReviewError('');
    setReviewErrors({});
  };
  const submitReview = async (event) => {
    event.preventDefault();
    setReviewError('');
    const errs = {};
    if (reviewForm.title.trim().length < 3) errs.title = 'Title must be at least 3 characters';
    if (reviewForm.comment.trim().length < 10) errs.comment = 'Review must be at least 10 characters';
    setReviewErrors(errs);
    if (Object.keys(errs).length) return;
    setReviewSaving(true);
    try {
      unwrap(await api.post('/reviews', { orderItemId: reviewItem.id, rating: reviewForm.rating, title: reviewForm.title.trim(), comment: reviewForm.comment.trim() }));
      toast.success('Thanks! Your review will appear on the product page after moderation.', 'Review submitted');
      setReviewItem(null);
      invalidate();
    } catch (err) {
      setReviewError(apiErrorMessage(err, 'We could not submit your review.'));
    } finally {
      setReviewSaving(false);
    }
  };

  if (isLoading) return <PageLoader label="Loading your order…" />;
  if (error || !order) {
    return (
      <div className="container-page max-w-3xl py-16">
        <ErrorState
          error={apiErrorMessage(error, 'We couldn’t find that order in your account.')}
          onRetry={refetch}
        />
        <div className="mt-5 text-center">
          <Button as={Link} to="/orders" variant="secondary">
            <ArrowLeft className="h-4 w-4" /> Back to my orders
          </Button>
        </div>
      </div>
    );
  }

  const expired = pending && new Date(order.reservationExpiresAt).getTime() <= now;
  const hasInvoice = ['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus);

  return (
    <div className="container-page max-w-5xl py-8 lg:py-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/orders" className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 underline-offset-2 hover:underline">
          <ArrowLeft className="h-4 w-4" /> All orders
        </Link>
        {hasInvoice && (
          <Button variant="secondary" size="sm" onClick={handleInvoice} loading={downloading} data-testid="download-invoice">
            <Download className="h-4 w-4" /> Download invoice
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="label-caps mb-2 text-clay-600">Order details</p>
          <h1 className="font-display text-4xl leading-tight text-forest-950 sm:text-5xl">#{order.orderNumber}</h1>
          <p className="mt-2 text-sm text-muted">
            Placed on {formatDateTime(order.createdAt)} · {order.totalQuantity} {order.totalQuantity === 1 ? 'item' : 'items'} from {order.groups.length} maker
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

      {/* Pending payment banner */}
      {pending && (
        <div className="mt-6 rounded-3xl border border-amber-200 bg-amber-50 p-5 sm:p-6" data-testid="pending-payment-panel">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
                {expired ? <ShieldAlert className="h-5 w-5" /> : <Clock className="h-5 w-5" />}
              </span>
              <div>
                <h2 className="text-2xl text-forest-950">{expired ? 'The payment window has expired' : 'Your order is reserved — complete payment'}</h2>
                <p className="mt-1 text-sm leading-relaxed text-amber-900/80">
                  {expired ? (
                    <>The reservation was released and the stock returned to the makers. No payment was taken for this order.</>
                  ) : (
                    <>
                      Stock is held for you until {formatDateTime(order.reservationExpiresAt)}.{' '}
                      <span className="font-semibold text-amber-900">
                        Time left: <Countdown to={order.reservationExpiresAt} />
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              {!expired && (
                <Button variant="accent" size="lg" onClick={handlePayNow} loading={payBusy} data-testid="resume-payment">
                  Pay {inr(order.grandTotal)} now
                </Button>
              )}
              <Button variant="secondary" size="lg" onClick={handleCancel} loading={cancelling} data-testid="cancel-order">
                {expired ? 'Close order' : 'Cancel order'}
              </Button>
            </div>
          </div>
          {payError && (
            <Notice tone="warn" className="mt-4">
              {payError}
            </Notice>
          )}
        </div>
      )}

      {order.status === 'placed' && (
        <Notice tone="info" title="Payment received — thank you!" className="mt-6">
          Your order is confirmed and the makers have been notified. You’ll get updates here and in your notifications as each shipment moves.
        </Notice>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_330px]">
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl text-forest-950">Shipments</h2>
            <span className="text-xs text-muted">Each maker fulfils and ships separately</span>
          </div>
          {order.groups.map((group) => (
            <GroupCard
              key={group.id}
              order={order}
              group={group}
              refunds={refunds}
              disputes={disputes}
              onRefund={openRefund}
              onDispute={openDispute}
              onReview={openReview}
              cancellingGroup={null}
            />
          ))}

          {/* Status history */}
          {order.statusHistory?.length > 0 && (
            <section className="card p-6">
              <h2 className="text-2xl text-forest-950">Order timeline</h2>
              <ol className="mt-4 space-y-4">
                {[...order.statusHistory].reverse().map((entry, index) => (
                  <li key={`${entry.status}-${entry.at}-${index}`} className="flex gap-3.5">
                    <span className="relative flex flex-col items-center">
                      <span className={clsx('mt-1 h-2.5 w-2.5 rounded-full', index === 0 ? 'bg-clay-500' : 'bg-forest-900/25')} />
                      {index < order.statusHistory.length - 1 && <span className="mt-1 w-px flex-1 bg-line" />}
                    </span>
                    <div className="pb-1">
                      <p className="text-sm font-semibold text-forest-950">{statusOf('order', entry.status).label}</p>
                      <p className="text-xs text-muted">{formatDateTime(entry.at)}</p>
                      {entry.note && <p className="mt-0.5 text-xs leading-relaxed text-ink/70">{entry.note}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>

        <aside className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          {/* Summary */}
          <div className="card p-6">
            <h2 className="font-display text-2xl text-forest-950">Payment summary</h2>
            <dl className="mt-4 space-y-2.5 text-sm">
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
              <div className="flex items-baseline justify-between border-t border-line pt-3">
                <dt className="font-semibold text-forest-950">Total</dt>
                <dd className="font-display text-2xl text-forest-950">{inr(order.grandTotal)}</dd>
              </div>
              {order.refundedTotal > 0 && (
                <div className="flex justify-between text-clay-700">
                  <dt>Refunded</dt>
                  <dd className="font-semibold">−{inr(order.refundedTotal)}</dd>
                </div>
              )}
            </dl>

            {order.payment && (
              <div className="mt-4 rounded-2xl border border-line bg-ivory/60 px-4 py-3 text-xs text-muted">
                <p className="flex items-center justify-between">
                  <span>Payment</span>
                  <StatusBadge meta={statusOf('payment', order.payment.status)} />
                </p>
                {order.payment.method && (
                  <p className="mt-2">
                    Method: <span className="font-medium capitalize text-ink/80">{order.payment.method}</span>
                  </p>
                )}
                {order.payment.providerPaymentId && (
                  <p className="mt-1 break-all">
                    Reference: <span className="font-mono text-ink/75">{order.payment.providerPaymentId}</span>
                  </p>
                )}
                {order.paidAt && <p className="mt-1">Paid on {formatDateTime(order.paidAt)}</p>}
              </div>
            )}
          </div>

          {/* Shipping address */}
          <div className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
              <MapPin className="h-4.5 w-4.5 text-clay-600" /> Delivery address
            </h2>
            <address className="mt-3 text-sm not-italic leading-relaxed text-ink/80">
              <p className="font-semibold text-forest-950">{order.shippingAddress.fullName}</p>
              <p>
                {order.shippingAddress.line1}
                {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ''}
              </p>
              <p>
                {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
              </p>
              <p>{order.shippingAddress.country}</p>
              <p className="mt-1.5 text-xs text-muted">Phone: {order.shippingAddress.phone}</p>
            </address>
          </div>

          {/* Refunds */}
          <div className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
              <RotateCcw className="h-4.5 w-4.5 text-clay-600" /> Refunds
            </h2>
            {refunds.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No refunds on this order. Eligible shipments show a “Request refund” button.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {refunds.map((r) => (
                  <li key={r.id} className="rounded-2xl border border-line bg-ivory/50 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-forest-950">{inr(r.amount)}</span>
                      <StatusBadge meta={statusOf('refund', r.status)} />
                    </div>
                    <p className="mt-1.5 text-ink/75">{refundReasonLabel(r.reasonCategory)}</p>
                    <p className="mt-0.5 text-muted">{formatDate(r.createdAt)}</p>
                    {r.adminNote && <p className="mt-1.5 rounded-lg bg-cream px-2.5 py-1.5 text-ink/75">Note: {r.adminNote}</p>}
                    {r.isLatePayment && <Badge tone="amber" className="mt-1.5">Late payment — auto refund</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Disputes */}
          <div className="card p-6">
            <h2 className="flex items-center gap-2 font-display text-2xl text-forest-950">
              <MessageSquareWarning className="h-4.5 w-4.5 text-clay-600" /> Disputes
            </h2>
            {disputes.length === 0 ? (
              <p className="mt-2 text-xs leading-relaxed text-muted">No disputes raised for this order. You can raise one per shipment if something isn’t right.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {disputes.map((d) => (
                  <li key={d.id} className="rounded-2xl border border-line bg-ivory/50 p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-forest-950">{d.subject}</span>
                      <StatusBadge meta={statusOf('dispute', d.status)} />
                    </div>
                    <p className="mt-1.5 leading-relaxed text-ink/75">{d.description}</p>
                    {d.resolutionNote && <p className="mt-2 rounded-lg bg-cream px-2.5 py-1.5 text-ink/75">Resolution: {d.resolutionNote}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      {/* ------------------------------------------------------------ Modals */}
      <Modal
        open={Boolean(refundGroup)}
        onClose={() => !refundSaving && setRefundGroup(null)}
        title="Request a refund"
        description={refundGroup ? `${refundGroup.vendorName} · shipment total ${inr(refundGroup.total)}` : ''}
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setRefundGroup(null)} disabled={refundSaving}>
              Cancel
            </Button>
            <Button size="sm" form="refund-form" type="submit" loading={refundSaving} data-testid="submit-refund">
              Submit refund request
            </Button>
          </>
        }
      >
        <form id="refund-form" onSubmit={submitRefund} noValidate className="space-y-4">
          {refundError && <Notice tone="error">{refundError}</Notice>}
          <Notice tone="info">
            The refund amount is calculated by our server and can never exceed what you paid for this shipment. An administrator
            reviews every request before the money is returned to your original payment method.
          </Notice>
          <Field label="Why are you requesting a refund?" htmlFor="refund-category" required>
            <Select id="refund-category" value={refundForm.reasonCategory} onChange={(e) => setRefundForm((f) => ({ ...f, reasonCategory: e.target.value }))}>
              {REFUND_CATEGORIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tell us what happened" htmlFor="refund-reason" required error={refundErrors.reason} hint="At least 10 characters. Include order details or photos references if helpful.">
            <Textarea id="refund-reason" rows={4} value={refundForm.reason} onChange={(e) => setRefundForm((f) => ({ ...f, reason: e.target.value }))} maxLength={1000} placeholder="Describe the issue with this shipment…" />
          </Field>
        </form>
      </Modal>

      <Modal
        open={Boolean(disputeGroup)}
        onClose={() => !disputeSaving && setDisputeGroup(null)}
        title="Raise a dispute"
        description={disputeGroup ? `${disputeGroup.vendorName} · our support team will review it` : ''}
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDisputeGroup(null)} disabled={disputeSaving}>
              Cancel
            </Button>
            <Button size="sm" form="dispute-form" type="submit" loading={disputeSaving} data-testid="submit-dispute">
              Open dispute
            </Button>
          </>
        }
      >
        <form id="dispute-form" onSubmit={submitDispute} noValidate className="space-y-4">
          {disputeError && <Notice tone="error">{disputeError}</Notice>}
          <Field label="Subject" htmlFor="dispute-subject" required error={disputeErrors.subject}>
            <Input id="dispute-subject" value={disputeForm.subject} onChange={(e) => setDisputeForm((f) => ({ ...f, subject: e.target.value }))} maxLength={160} placeholder="e.g. Package arrived with a broken lid" />
          </Field>
          <Field label="Describe the problem" htmlFor="dispute-description" required error={disputeErrors.description} hint="At least 20 characters. Be specific so we can help quickly.">
            <Textarea id="dispute-description" rows={5} value={disputeForm.description} onChange={(e) => setDisputeForm((f) => ({ ...f, description: e.target.value }))} maxLength={3000} placeholder="What happened, what you expected, and how we can make it right…" />
          </Field>
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewItem)}
        onClose={() => !reviewSaving && setReviewItem(null)}
        title="Write a review"
        description={reviewItem ? `${reviewItem.productName} — ${reviewItem.skuTitle}` : ''}
        size="md"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setReviewItem(null)} disabled={reviewSaving}>
              Cancel
            </Button>
            <Button size="sm" form="review-form" type="submit" loading={reviewSaving} data-testid="submit-review">
              Submit review
            </Button>
          </>
        }
      >
        <form id="review-form" onSubmit={submitReview} noValidate className="space-y-4">
          {reviewError && <Notice tone="error">{reviewError}</Notice>}
          <div>
            <p className="field-label">Your rating</p>
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Rating out of 5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={reviewForm.rating === n}
                  aria-label={`${n} star${n === 1 ? '' : 's'}`}
                  onClick={() => setReviewForm((f) => ({ ...f, rating: n }))}
                  className="flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:bg-sand"
                >
                  <Star className={clsx('h-7 w-7', n <= reviewForm.rating ? 'fill-gold text-gold' : 'fill-transparent text-forest-900/20')} strokeWidth={1.6} />
                </button>
              ))}
              <span className="ml-2 text-sm font-semibold text-ink/75">{reviewForm.rating} / 5</span>
            </div>
          </div>
          <Field label="Headline" htmlFor="review-title" required error={reviewErrors.title}>
            <Input id="review-title" value={reviewForm.title} onChange={(e) => setReviewForm((f) => ({ ...f, title: e.target.value }))} maxLength={120} placeholder="Sum up your experience in a few words" />
          </Field>
          <Field label="Your review" htmlFor="review-comment" required error={reviewErrors.comment} hint="At least 10 characters. Reviews are checked by our moderators before appearing publicly.">
            <Textarea id="review-comment" rows={5} value={reviewForm.comment} onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))} maxLength={2000} placeholder="What did you love? How was the quality, packaging and fit?" />
          </Field>
        </form>
      </Modal>

      <PaymentPanel session={session} open={payOpen} onClose={() => setPayOpen(false)} onPaid={handlePaid} onSessionExpired={handleSessionExpired} />
    </div>
  );
}
