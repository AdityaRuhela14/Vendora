import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgePercent,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import { api, unwrap, apiErrorMessage, apiErrorCode, newIdempotencyKey } from '../lib/api';
import { inr, formatDateTime } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { toast } from '../store/toastStore';
import AddressFields, { EMPTY_ADDRESS, addressPayload, validateAddress } from '../components/AddressForm';
import PaymentPanel from '../components/PaymentPanel';
import { Badge, Button, EmptyState, Input, Notice, PageLoader, SafeImage, Skeleton } from '../components/ui';

function Countdown({ to }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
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

export default function CheckoutPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const { cart, quote, couponCode, loaded, fetchCart, refreshQuote, applyCoupon } = useCartStore();

  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [newAddress, setNewAddress] = useState(() => ({ ...EMPTY_ADDRESS, fullName: user?.name || '', phone: user?.phone || '' }));
  const [addressErrors, setAddressErrors] = useState({});
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressError, setAddressError] = useState('');

  const [couponInput, setCouponInput] = useState(couponCode);
  const [couponBusy, setCouponBusy] = useState(false);

  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState('');
  const [created, setCreated] = useState(null);
  const [payOpen, setPayOpen] = useState(false);
  const [expired, setExpired] = useState(false);
  const [finalizedOrderId, setFinalizedOrderId] = useState(null);

  const attemptRef = useRef({ sig: '', key: '' });

  const { data: addresses = [], isLoading: addressesLoading } = useQuery({
    queryKey: ['addresses'],
    queryFn: async () => unwrap(await api.get('/addresses')).addresses,
  });

  useEffect(() => {
    if (!loaded) fetchCart();
  }, [loaded, fetchCart]);

  useEffect(() => {
    if (loaded && !created && cart.items.length > 0 && !quote) refreshQuote();
  }, [loaded, created, cart.items.length, quote, refreshQuote]);

  const effectiveAddressId =
    selectedAddressId && addresses.some((a) => a.id === selectedAddressId)
      ? selectedAddressId
      : addresses.find((a) => a.isDefault)?.id || addresses[0]?.id || null;

  const saveAddress = async () => {
    setAddressError('');
    const errors = validateAddress(newAddress);
    setAddressErrors(errors);
    if (Object.keys(errors).length) return;
    setSavingAddress(true);
    try {
      const { address } = unwrap(await api.post('/addresses', addressPayload(newAddress)));
      await queryClient.invalidateQueries({ queryKey: ['addresses'] });
      setSelectedAddressId(address.id);
      setShowAddressForm(false);
      setNewAddress({ ...EMPTY_ADDRESS, fullName: user?.name || '', phone: user?.phone || '' });
      toast.success('Delivery address saved.');
    } catch (error) {
      setAddressError(apiErrorMessage(error, 'We could not save that address.'));
    } finally {
      setSavingAddress(false);
    }
  };

  const handleCoupon = async (event) => {
    event.preventDefault();
    const code = couponInput.trim().toUpperCase();
    setCouponBusy(true);
    const result = await applyCoupon(code);
    setCouponBusy(false);
    if (!code) return;
    if (result?.coupon?.valid) toast.success(`Coupon ${code} applied — you saved ${inr(result.coupon.discount)}.`);
    else toast.error(result?.coupon?.reason || 'That coupon code isn’t valid for this order.');
  };

  const handlePlaceOrder = async () => {
    setPlaceError('');
    setFinalizedOrderId(null);
    if (!effectiveAddressId) {
      setPlaceError('Add a delivery address before placing your order.');
      return;
    }
    const signature = JSON.stringify({
      items: cart.items.map((item) => [item.skuId, item.quantity]),
      addressId: effectiveAddressId,
      couponCode: couponCode || '',
    });
    if (attemptRef.current.sig !== signature) {
      attemptRef.current = { sig: signature, key: newIdempotencyKey() };
    }
    setPlacing(true);
    try {
      const data = unwrap(
        await api.post(
          '/checkout',
          { addressId: effectiveAddressId, couponCode: couponCode || '' },
          { headers: { 'Idempotency-Key': attemptRef.current.key } },
        ),
      );
      setCreated(data);
      setPayOpen(true);
      setExpired(false);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      fetchCart();
    } catch (error) {
      const code = apiErrorCode(error);
      if (code === 'CHECKOUT_FINALIZED') {
        setPlaceError('This checkout has already been completed.');
        setFinalizedOrderId(error.response?.data?.error?.details?.orderId || null);
      } else {
        setPlaceError(apiErrorMessage(error, 'We could not place your order. Please review your bag and try again.'));
      }
      if (['CART_EMPTY', 'CART_ITEM_UNAVAILABLE', 'INSUFFICIENT_STOCK', 'PRODUCT_UNAVAILABLE', 'COUPON_INVALID', 'INVALID_ADDRESS'].includes(code)) {
        fetchCart();
        queryClient.invalidateQueries({ queryKey: ['addresses'] });
      }
    } finally {
      setPlacing(false);
    }
  };

  const handlePaid = (data) => {
    setPayOpen(false);
    useCartStore.getState().reset();
    useCartStore.getState().fetchCart();
    queryClient.invalidateQueries({ queryKey: ['orders'] });
    queryClient.invalidateQueries({ queryKey: ['unread'] });
    toast.success(data.message || 'Payment verified — your order is confirmed.', 'Order confirmed');
    navigate(`/orders/${data.order.id}`, { replace: true, state: { justPaid: true, lateCapture: Boolean(data.lateCapture) } });
  };

  const handleSessionExpired = () => {
    setPayOpen(false);
    setExpired(true);
    fetchCart();
    queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  // ------------------------------------------------------------ Pending payment state
  if (created) {
    const { order, checkout } = created;
    return (
      <div className="container-page max-w-3xl py-10 lg:py-14">
        <div className="card p-6 sm:p-10" data-testid="checkout-payment-step">
          <p className="label-caps text-clay-600">Step 2 of 2 · Payment</p>
          <h1 className="mt-2 text-3xl text-forest-950 sm:text-4xl">{expired ? 'Reservation window closed' : 'Your order is reserved — complete payment'}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Order <span className="font-semibold text-ink">{order.orderNumber}</span> · {order.groups.length} {order.groups.length === 1 ? 'shipment' : 'shipments'} ·{' '}
            {order.groups.length} maker{order.groups.length === 1 ? '' : 's'}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-ivory/70 px-5 py-4">
            <div>
              <p className="label-caps text-muted">Amount payable</p>
              <p className="mt-1 font-display text-3xl text-forest-950">{inr(order.grandTotal)}</p>
            </div>
            <div className="text-right text-sm">
              <p className="flex items-center justify-end gap-1.5 text-muted">
                <Clock className="h-3.5 w-3.5" /> Reserved until
              </p>
              <p className="mt-1 font-semibold text-forest-900">{formatDateTime(order.reservationExpiresAt)}</p>
              {!expired && (
                <p className="mt-0.5 text-xs text-muted">
                  Time left: <Countdown to={order.reservationExpiresAt} />
                </p>
              )}
            </div>
          </div>

          {expired ? (
            <Notice tone="warn" title="The payment window expired" className="mt-5">
              Your reservation was released and the stock returned to the makers. No payment was taken. You can{' '}
              <Link to={`/orders/${order.id}`} className="font-semibold underline underline-offset-2">
                view the order
              </Link>{' '}
              or add the items to a new bag and check out again.
            </Notice>
          ) : (
            <Notice tone="info" title="What happens next" className="mt-5">
              Click <strong>Pay now</strong> to open the payment step. Stock stays reserved for you until the timer above runs
              out. If a payment is captured after expiry, it’s not lost — it’s automatically queued for a full refund.
            </Notice>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {!expired && (
              <Button size="lg" onClick={() => setPayOpen(true)} data-testid="open-payment">
                Pay now · {inr(order.grandTotal)} <ArrowRight className="h-4 w-4" />
              </Button>
            )}
            <Button as={Link} to={`/orders/${order.id}`} size="lg" variant="secondary">
              View order
            </Button>
            <Button as={Link} to="/products" size="lg" variant="ghost">
              Keep shopping
            </Button>
          </div>
        </div>

        <PaymentPanel session={checkout} open={payOpen} onClose={() => setPayOpen(false)} onPaid={handlePaid} onSessionExpired={handleSessionExpired} />
      </div>
    );
  }

  // ------------------------------------------------------------ Loading / guards
  if (!loaded || (cart.items.length > 0 && !quote && !placeError)) {
    return <PageLoader label="Preparing your checkout…" />;
  }

  if (cart.items.length === 0) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is empty"
          description="Add a few pieces before heading to checkout — we’ll hold them for you while you pay."
          action={
            <Button as={Link} to="/products">
              Browse products
            </Button>
          }
          className="card mx-auto max-w-xl"
        />
      </div>
    );
  }

  const hasIssues = cart.items.some((item) => !item.available);
  const coupon = quote?.coupon;

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps mb-2 text-clay-600">Secure checkout</p>
          <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">Where should it go?</h1>
        </div>
        <Link to="/cart" className="text-sm font-semibold text-forest-800 underline-offset-2 hover:underline">
          ← Back to bag
        </Link>
      </div>

      {placeError && (
        <Notice tone="error" title="Order not placed" className="mb-6" action={finalizedOrderId ? <Button as={Link} to={`/orders/${finalizedOrderId}`} size="sm" variant="secondary">View order</Button> : undefined}>
          {placeError}
        </Notice>
      )}
      {hasIssues && (
        <Notice tone="warn" title="Some bag items are unavailable" className="mb-6">
          Please remove or update the unavailable items in your <Link to="/cart" className="font-semibold underline underline-offset-2">bag</Link> before placing the order.
        </Notice>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_370px]">
        <div className="space-y-6">
          {/* Step 1 — Address */}
          <section className="card p-6" aria-labelledby="checkout-address-heading">
            <div className="flex items-center justify-between gap-3">
              <h2 id="checkout-address-heading" className="flex items-center gap-2.5 font-display text-2xl text-forest-950">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-900 text-xs font-bold text-ivory">1</span>
                Delivery address
              </h2>
              {!showAddressForm && (
                <Button variant="secondary" size="sm" onClick={() => setShowAddressForm(true)} data-testid="add-address-toggle">
                  <Plus className="h-3.5 w-3.5" /> New address
                </Button>
              )}
            </div>

            {addressesLoading ? (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-28 rounded-2xl" />
                <Skeleton className="h-28 rounded-2xl" />
              </div>
            ) : addresses.length === 0 && !showAddressForm ? (
              <div className="mt-5 rounded-2xl border border-dashed border-line bg-ivory/60 px-5 py-8 text-center">
                <MapPin className="mx-auto h-6 w-6 text-forest-700" />
                <p className="mt-2 font-semibold text-forest-950">No saved addresses yet</p>
                <p className="mt-1 text-sm text-muted">Add where you’d like your order delivered.</p>
                <Button className="mt-4" onClick={() => setShowAddressForm(true)}>
                  <Plus className="h-4 w-4" /> Add delivery address
                </Button>
              </div>
            ) : (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {addresses.map((address) => {
                  const active = effectiveAddressId === address.id;
                  return (
                    <label
                      key={address.id}
                      className={`relative flex cursor-pointer gap-3 rounded-2xl border p-4 transition-all ${
                        active ? 'border-forest-900 bg-forest-50/70 shadow-soft' : 'border-line bg-cream hover:border-forest-900/30'
                      }`}
                      data-testid="address-option"
                    >
                      <input
                        type="radio"
                        name="address"
                        className="mt-1 h-4 w-4 accent-forest-900"
                        checked={active}
                        onChange={() => setSelectedAddressId(address.id)}
                      />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-forest-950">{address.fullName}</span>
                          <Badge tone="neutral">{address.label}</Badge>
                          {address.isDefault && <Badge tone="green">Default</Badge>}
                        </span>
                        <span className="mt-1 block leading-relaxed text-ink/75">
                          {address.line1}
                          {address.line2 ? `, ${address.line2}` : ''}, {address.city}, {address.state} {address.postalCode}
                        </span>
                        <span className="mt-1 block text-xs text-muted">{address.phone}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {showAddressForm && (
              <div className="mt-5 rounded-2xl border border-line bg-ivory/50 p-5" data-testid="new-address-form">
                <p className="mb-4 font-semibold text-forest-950">New delivery address</p>
                {addressError && (
                  <Notice tone="error" className="mb-4">
                    {addressError}
                  </Notice>
                )}
                <AddressFields value={newAddress} onChange={setNewAddress} errors={addressErrors} idPrefix="checkout-address" />
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button onClick={saveAddress} loading={savingAddress} data-testid="save-address">
                    Save address
                  </Button>
                  <Button variant="ghost" onClick={() => { setShowAddressForm(false); setAddressErrors({}); setAddressError(''); }}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* Step 2 — Items */}
          <section className="card p-6" aria-labelledby="checkout-items-heading">
            <h2 id="checkout-items-heading" className="flex items-center gap-2.5 font-display text-2xl text-forest-950">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-900 text-xs font-bold text-ivory">2</span>
              Review your items
            </h2>
            <p className="mt-1.5 text-xs text-muted">Each maker ships their pieces separately and is paid for their own fulfilment.</p>

            <div className="mt-5 space-y-5">
              {(quote?.groups || []).map((group) => (
                <div key={group.vendorId} className="overflow-hidden rounded-2xl border border-line">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ivory/60 px-4 py-3">
                    <p className="inline-flex items-center gap-2 text-sm font-semibold text-forest-950">
                      <Store className="h-4 w-4 text-clay-600" /> {group.vendorName}
                    </p>
                    <p className="inline-flex items-center gap-1.5 text-xs text-muted">
                      <Truck className="h-3.5 w-3.5" /> Shipping {group.shippingTotal === 0 ? <Badge tone="green">Free</Badge> : inr(group.shippingTotal)}
                    </p>
                  </div>
                  <ul className="divide-y divide-line/70">
                    {(quote?.items || [])
                      .filter((item) => item.vendorId === group.vendorId)
                      .map((item) => (
                        <li key={item.skuId} className="flex items-center gap-3 px-4 py-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-sand">
                            <SafeImage src={item.image} alt={item.name} className="h-full w-full object-cover" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-forest-950">{item.name}</p>
                            <p className="text-xs text-muted">
                              {item.skuTitle} · Qty {item.quantity} · {inr(item.unitPrice)} each
                            </p>
                          </div>
                          <span className="shrink-0 text-sm font-semibold text-forest-950">{inr(item.lineTotal)}</span>
                        </li>
                      ))}
                  </ul>
                  <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 border-t border-line bg-ivory/40 px-4 py-2.5 text-xs text-muted">
                    <span>Items {inr(group.subtotal)}</span>
                    {group.discountTotal > 0 && <span className="text-forest-700">Discount −{inr(group.discountTotal)}</span>}
                    <span>GST {inr(group.taxTotal)}</span>
                    <span>Shipping {group.shippingTotal === 0 ? 'Free' : inr(group.shippingTotal)}</span>
                    <span className="font-semibold text-forest-950">Total {inr(group.total)}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Step 3 — Payment */}
          <section className="card p-6" aria-labelledby="checkout-payment-heading">
            <h2 id="checkout-payment-heading" className="flex items-center gap-2.5 font-display text-2xl text-forest-950">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-forest-900 text-xs font-bold text-ivory">3</span>
              Payment
            </h2>
            <div className="mt-4 flex items-start gap-3 rounded-2xl border border-line bg-ivory/60 p-4 text-sm leading-relaxed text-ink/75">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-forest-700" />
              <div>
                <p className="font-semibold text-forest-950">Pay securely after placing your order</p>
                <p className="mt-1 text-[13px]">
                  Placing the order reserves your stock atomically and opens the payment step. With Razorpay you can pay by UPI,
                  card, netbanking or wallet. We confirm your order only after the payment is verified on our server.
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-6">
            <h2 className="font-display text-2xl text-forest-950">Order summary</h2>

            <form onSubmit={handleCoupon} className="mt-4">
              <label htmlFor="checkout-coupon" className="field-label">
                Coupon code
              </label>
              <div className="flex gap-2">
                <Input
                  id="checkout-coupon"
                  value={couponInput}
                  onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                  placeholder="e.g. WELCOME10"
                  className="uppercase"
                  maxLength={32}
                  disabled={Boolean(couponCode) && coupon?.valid}
                />
                {coupon?.code && coupon.valid ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    onClick={async () => {
                      setCouponInput('');
                      await applyCoupon('');
                    }}
                  >
                    Remove
                  </Button>
                ) : (
                  <Button type="submit" variant="secondary" size="md" loading={couponBusy}>
                    Apply
                  </Button>
                )}
              </div>
              {coupon?.code && coupon.valid && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700">
                  <BadgePercent className="h-3.5 w-3.5" /> {coupon.code} applied · you save {inr(coupon.discount)}
                </p>
              )}
              {coupon?.code && !coupon.valid && couponInput.trim() && <p className="mt-2 text-xs font-medium text-clay-700">{coupon.reason || 'This coupon isn’t valid for this order.'}</p>}
            </form>

            {quote && (
              <>
                <dl className="mt-5 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted">Subtotal</dt>
                    <dd className="font-medium text-ink">{inr(quote.subtotal)}</dd>
                  </div>
                  {quote.discountTotal > 0 && (
                    <div className="flex justify-between text-forest-700">
                      <dt>Coupon discount</dt>
                      <dd className="font-semibold">−{inr(quote.discountTotal)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt className="text-muted">GST</dt>
                    <dd className="font-medium text-ink">{inr(quote.taxTotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted">Shipping</dt>
                    <dd className="font-medium text-ink">{quote.shippingTotal === 0 ? <span className="text-forest-700">Free</span> : inr(quote.shippingTotal)}</dd>
                  </div>
                </dl>

                <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
                  <span className="font-semibold text-forest-950">Total payable</span>
                  <span className="font-display text-3xl text-forest-950" data-testid="checkout-grand-total">
                    {inr(quote.grandTotal)}
                  </span>
                </div>

                <Button
                  size="lg"
                  className="mt-5 w-full"
                  onClick={handlePlaceOrder}
                  loading={placing}
                  disabled={hasIssues || !effectiveAddressId || !quote}
                  data-testid="place-order"
                >
                  Place order &amp; pay <ArrowRight className="h-4 w-4" />
                </Button>
                {!effectiveAddressId && <p className="mt-2 text-center text-xs text-clay-700">Add a delivery address to continue.</p>}
                <ul className="mt-4 space-y-1.5 text-[11.5px] leading-relaxed text-muted">
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" /> Stock reserved for {quote.reservationMinutes} minutes while you pay
                  </li>
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" /> Repeated clicks won’t create duplicate orders
                  </li>
                  <li className="flex items-start gap-1.5">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" /> Failed payments never mark your order as paid
                  </li>
                </ul>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
