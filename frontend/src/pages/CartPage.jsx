import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BadgePercent,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { toast } from '../store/toastStore';
import { inr } from '../lib/format';
import { Badge, Button, EmptyState, Input, Notice, PageLoader, SafeImage, Skeleton } from '../components/ui';

export default function CartPage() {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const {
    cart,
    quote,
    couponCode,
    loaded,
    loading,
    busySku,
    fetchCart,
    refreshQuote,
    updateItem,
    removeItem,
    applyCoupon,
  } = useCartStore();
  const [couponInput, setCouponInput] = useState(couponCode);
  const [couponBusy, setCouponBusy] = useState(false);

  const isCustomer = user?.role === 'customer';

  useEffect(() => {
    if (isCustomer && !loaded) fetchCart();
  }, [isCustomer, loaded, fetchCart]);

  useEffect(() => {
    if (isCustomer && loaded && cart.items.length > 0 && !quote) refreshQuote();
  }, [isCustomer, loaded, cart.items.length, quote, refreshQuote]);

  if (!user) {
    return (
      <div className="container-page py-16">
        <div className="card mx-auto max-w-lg px-6 py-12 text-center">
          <ShoppingBag className="mx-auto h-8 w-8 text-forest-700" />
          <h1 className="mt-4 text-3xl text-forest-950">Sign in to see your bag</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">Your bag is saved to your Vendora account, so it follows you across devices.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button as={Link} to="/login?next=/cart">
              Sign in <ArrowRight className="h-4 w-4" />
            </Button>
            <Button as={Link} to="/products" variant="secondary">
              Browse products
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!isCustomer) {
    return (
      <div className="container-page py-16">
        <div className="card mx-auto max-w-lg px-6 py-12 text-center">
          <ShoppingBag className="mx-auto h-8 w-8 text-forest-700" />
          <h1 className="mt-4 text-3xl text-forest-950">Bags are for shopper accounts</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You’re signed in with a {user.role} account. Vendor and admin accounts manage the marketplace rather than shop on it.
          </p>
          <Button as={Link} to={user.role === 'admin' ? '/admin' : '/vendor'} className="mt-6">
            Go to your dashboard
          </Button>
        </div>
      </div>
    );
  }

  if (!loaded && loading) return <PageLoader label="Fetching your bag…" />;

  if (cart.items.length === 0) {
    return (
      <div className="container-page py-16">
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is feeling light"
          description="Explore handcrafted pieces from independent makers and add something you’ll love."
          action={
            <Button as={Link} to="/products">
              Start exploring <ArrowRight className="h-4 w-4" />
            </Button>
          }
          className="card mx-auto max-w-2xl"
        />
      </div>
    );
  }

  const hasIssues = cart.items.some((item) => !item.available);
  const groups = quote?.groups || [];
  const coupon = quote?.coupon;

  const stepQty = async (item, next) => {
    if (next < 1) return;
    const result = await updateItem(item.skuId, next);
    if (!result.ok) toast.error(result.error);
  };

  const handleRemove = async (item) => {
    const result = await removeItem(item.skuId);
    if (result.ok) toast.info(`${item.product.name} removed from your bag.`);
    else toast.error(result.error);
  };

  const handleCoupon = async (event) => {
    event.preventDefault();
    const code = couponInput.trim().toUpperCase();
    setCouponBusy(true);
    const result = await applyCoupon(code);
    setCouponBusy(false);
    if (!code) return;
    if (result?.coupon?.valid) toast.success(`Coupon ${code} applied — you saved ${inr(result.coupon.discount)}.`);
    else toast.error(result?.coupon?.reason || 'That coupon code isn’t valid for this bag.');
  };

  const removeCoupon = async () => {
    setCouponInput('');
    await applyCoupon('');
  };

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="mb-8">
        <p className="label-caps mb-2 text-clay-600">Your bag</p>
        <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">Almost yours</h1>
        <p className="mt-2 text-sm text-muted">
          {cart.summary.itemCount} {cart.summary.itemCount === 1 ? 'item' : 'items'} from {groups.length || new Set(cart.items.map((i) => i.vendor.id)).size} maker
          {(groups.length || new Set(cart.items.map((i) => i.vendor.id)).size) === 1 ? '' : 's'} — prices are confirmed by our server at checkout.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
        {/* Items */}
        <div className="space-y-4">
          {cart.items.map((item) => {
            const maxQty = Math.min(10, Math.max(1, item.availableQty || 1));
            const busy = busySku === item.skuId;
            return (
              <article key={item.skuId} className="card flex gap-4 p-4 sm:gap-5 sm:p-5" data-testid="cart-item">
                <Link to={item.product.slug ? `/products/${item.product.slug}` : '/products'} className="block h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-sand sm:h-28 sm:w-28">
                  <SafeImage src={item.product.image} alt={item.product.name} className="h-full w-full object-cover" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="label-caps text-[10px] text-clay-600">{item.vendor.name}</p>
                      <Link to={item.product.slug ? `/products/${item.product.slug}` : '/products'} className="mt-0.5 block truncate font-display text-xl leading-snug text-forest-950 hover:text-forest-700">
                        {item.product.name}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted">
                        {item.sku.title} <span className="font-mono">· {item.sku.code}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemove(item)}
                      disabled={busy}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                      aria-label={`Remove ${item.product.name} from bag`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {!item.available && (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                      <AlertTriangle className="h-3.5 w-3.5" /> {item.issue}
                    </p>
                  )}

                  <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-3">
                    <div className="inline-flex h-9 items-center rounded-full border border-line bg-ivory">
                      <button
                        type="button"
                        onClick={() => stepQty(item, item.quantity - 1)}
                        disabled={busy || item.quantity <= 1 || !item.available}
                        className="flex h-full w-9 items-center justify-center rounded-l-full text-ink/70 transition-colors hover:bg-sand disabled:opacity-40"
                        aria-label={`Decrease quantity of ${item.product.name}`}
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold" data-testid="cart-qty">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => stepQty(item, item.quantity + 1)}
                        disabled={busy || item.quantity >= maxQty || !item.available}
                        className="flex h-full w-9 items-center justify-center rounded-r-full text-ink/70 transition-colors hover:bg-sand disabled:opacity-40"
                        aria-label={`Increase quantity of ${item.product.name}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="text-right">
                      <p className="text-[15px] font-semibold text-forest-950">{inr(item.lineTotal)}</p>
                      <p className="text-[11px] text-muted">
                        {inr(item.unitPrice)} each
                        {item.lineSavings > 0 && <span className="ml-1.5 font-medium text-clay-700">Save {inr(item.lineSavings)}</span>}
                      </p>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {hasIssues && (
            <Notice tone="warn" title="Some items need attention">
              Remove or adjust the unavailable items above before checking out. Stock changes quickly on a marketplace — we
              re-verify everything at checkout.
            </Notice>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <Button as={Link} to="/products" variant="ghost" size="sm">
              ← Continue shopping
            </Button>
            <p className="inline-flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-forest-700" /> Totals are calculated securely on our server
            </p>
          </div>
        </div>

        {/* Summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="card p-6">
            <h2 className="font-display text-2xl text-forest-950">Order summary</h2>

            <form onSubmit={handleCoupon} className="mt-4">
              <label htmlFor="coupon" className="field-label">
                Coupon code
              </label>
              <div className="flex gap-2">
                <Input
                  id="coupon"
                  value={couponInput}
                  onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                  placeholder="e.g. WELCOME10"
                  className="uppercase"
                  maxLength={32}
                  disabled={!quote}
                />
                <Button type="submit" variant="secondary" size="md" loading={couponBusy} disabled={!quote} data-testid="apply-coupon">
                  Apply
                </Button>
              </div>
              {coupon?.code && coupon.valid && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-forest-100 bg-forest-50 px-3 py-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-forest-800">
                    <BadgePercent className="h-3.5 w-3.5" /> {coupon.code} applied · −{inr(coupon.discount)}
                  </span>
                  <button type="button" onClick={removeCoupon} className="font-semibold text-clay-700 underline-offset-2 hover:underline">
                    Remove
                  </button>
                </div>
              )}
              {coupon?.code && !coupon.valid && couponInput.trim() && (
                <p className="mt-2 text-xs font-medium text-clay-700">{coupon.reason || 'This coupon isn’t valid for your bag.'}</p>
              )}
            </form>

            {!quote ? (
              <div className="mt-5 space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : (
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

                  {groups.length > 0 && (
                    <div className="space-y-1.5 rounded-xl bg-ivory/70 px-3.5 py-3 text-xs">
                      {groups.map((group) => (
                        <div key={group.vendorId} className="flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-1.5 text-muted">
                            <Store className="h-3 w-3 shrink-0" />
                            <span className="truncate">{group.vendorName}</span>
                          </span>
                          <span className="shrink-0 font-medium text-ink/80">
                            {inr(group.total)} {group.shippingTotal === 0 ? <Badge tone="green" className="ml-1">Free ship</Badge> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </dl>

                {quote.freeShippingThreshold > 0 && (
                  <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted">
                    <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Each maker ships separately. Orders of {inr(quote.freeShippingThreshold)} or more (after discount, before tax) from a single maker ship free.
                  </p>
                )}

                <div className="mt-4 flex items-baseline justify-between border-t border-line pt-4">
                  <span className="font-semibold text-forest-950">Total</span>
                  <span className="font-display text-3xl text-forest-950" data-testid="cart-grand-total">
                    {inr(quote.grandTotal)}
                  </span>
                </div>

                <Button
                  size="lg"
                  className="mt-5 w-full"
                  disabled={hasIssues}
                  onClick={() => navigate('/checkout')}
                  data-testid="proceed-to-checkout"
                >
                  Proceed to checkout <ArrowRight className="h-4 w-4" />
                </Button>
                <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
                  You won’t be charged yet. Stock is reserved the moment you place the order and held for {quote.reservationMinutes} minutes while you pay.
                </p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
