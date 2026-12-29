import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
} from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage, apiErrorStatus } from '../lib/api';
import { inr, stockLabel } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { useCartStore } from '../store/cartStore';
import { toast } from '../store/toastStore';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Notice,
  PageLoader,
  SafeImage,
  SectionHeading,
  StarRating,
} from '../components/ui';
import ProductCard from '../components/ProductCard';
import { discountPercent } from '../components/ProductCard';

function ReviewCard({ review }) {
  return (
    <article className="border-b border-line/70 pb-5 last:border-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StarRating value={review.rating} />
        {review.verifiedPurchase && (
          <Badge tone="green">
            <BadgeCheck className="h-3 w-3" /> Verified purchase
          </Badge>
        )}
        <span className="text-xs text-muted">{new Date(review.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </div>
      <h4 className="mt-2 font-display text-lg text-forest-950">{review.title}</h4>
      <p className="mt-1 text-sm leading-relaxed text-ink/75">{review.comment}</p>
      <p className="mt-2 text-xs font-medium text-muted">— {review.customerName}</p>
    </article>
  );
}

export default function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const addItem = useCartStore((state) => state.addItem);
  const busySku = useCartStore((state) => state.busySku);

  const [selectedSkuId, setSelectedSkuId] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const [activeImage, setActiveImage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  const [cartError, setCartError] = useState('');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['product', slug],
    queryFn: async () => unwrap(await api.get(`/products/${slug}`)),
    retry: (count, err) => apiErrorStatus(err) !== 404 && count < 1,
  });

  if (isLoading) return <PageLoader label="Unwrapping the piece…" />;
  if (error || !data?.product) {
    const notFound = apiErrorStatus(error) === 404;
    return (
      <div className="container-page py-16">
        {notFound ? (
          <EmptyState
            icon={ShoppingBag}
            title="This piece is no longer on the shelf"
            description="It may have been archived by its maker or is awaiting re-approval. Plenty more to discover."
            action={
              <Button as={Link} to="/products">
                Browse the collection
              </Button>
            }
            className="card"
          />
        ) : (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        )}
      </div>
    );
  }

  const { product, related } = data;
  const images = product.images || [];
  const skus = product.skus || [];
  const selectedSku = skus.find((s) => s.id === selectedSkuId) || skus.find((s) => s.inStock) || skus[0] || null;
  const available = selectedSku ? Math.max(0, selectedSku.available) : 0;
  const canBuy = Boolean(selectedSku && selectedSku.inStock && available > 0);
  const effectiveQty = Math.min(Math.max(1, quantity), Math.max(1, Math.min(10, available || 1)));
  const shownPrice = selectedSku ? selectedSku.price : product.minPrice;
  const shownCompare = selectedSku ? selectedSku.compareAtPrice : 0;
  const discount = discountPercent(shownPrice, shownCompare);
  const heroImage = images[Math.min(activeImage, Math.max(0, images.length - 1))];
  const attributes = selectedSku ? Object.entries(selectedSku.attributes || {}) : [];
  const ratingCount = product.ratingCount || 0;
  const breakdownTotal = Math.max(1, ratingCount);

  const handleAdd = async () => {
    setCartError('');
    setAdded(false);
    if (!user) {
      navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
      return;
    }
    if (user.role !== 'customer') {
      setCartError('Only shopper accounts can add items to a bag. Sign in with a customer account to purchase.');
      return;
    }
    if (!selectedSku) return;
    setAdding(true);
    const result = await addItem(selectedSku.id, effectiveQty);
    setAdding(false);
    if (result.ok) {
      setAdded(true);
      toast.success(`${product.name} — ${selectedSku.title} added to your bag.`);
    } else {
      setCartError(result.error);
      toast.error(result.error);
    }
  };

  return (
    <div className="container-page py-6 lg:py-10">
      <nav className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted" aria-label="Breadcrumb">
        <Link to="/" className="hover:text-forest-800">
          Home
        </Link>
        <span>/</span>
        <Link to="/products" className="hover:text-forest-800">
          Shop
        </Link>
        <span>/</span>
        <Link to={`/products?category=${product.category.slug}`} className="hover:text-forest-800">
          {product.category.name}
        </Link>
        <span>/</span>
        <span className="text-ink/70">{product.name}</span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        {/* Gallery */}
        <div>
          <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] bg-sand shadow-soft">
            <SafeImage src={heroImage?.url} alt={heroImage?.alt || product.name} className="h-full w-full object-cover" />
            {discount > 0 && (
              <span className="absolute left-5 top-5 rounded-full bg-cream/95 px-3 py-1.5 text-xs font-bold text-clay-700 shadow-soft">−{discount}%</span>
            )}
          </div>
          {images.length > 1 && (
            <div className="no-scrollbar mt-4 flex gap-3 overflow-x-auto pb-1">
              {images.map((img, index) => (
                <button
                  key={`${img.url}-${index}`}
                  type="button"
                  onClick={() => setActiveImage(index)}
                  aria-label={`Show image ${index + 1}`}
                  aria-current={index === activeImage}
                  className={clsx(
                    'h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-2 bg-sand transition-all',
                    index === activeImage ? 'border-forest-900' : 'border-transparent opacity-70 hover:opacity-100',
                  )}
                >
                  <SafeImage src={img.url} alt={img.alt || `View ${index + 1}`} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details */}
        <div>
          <Link to={`/vendors/${product.vendor.slug}`} className="label-caps inline-flex items-center gap-1.5 text-clay-700 hover:text-clay-600">
            <Store className="h-3.5 w-3.5" /> {product.vendor.businessName}
          </Link>
          <h1 className="mt-3 text-4xl leading-[1.08] text-forest-950 sm:text-[44px]">{product.name}</h1>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {ratingCount > 0 ? (
              <StarRating value={product.ratingAverage} size={16} showValue count={ratingCount} />
            ) : (
              <span className="text-sm text-muted">No reviews yet — be the first after your purchase.</span>
            )}
            {product.brand && <span className="text-sm text-muted">· {product.brand}</span>}
          </div>

          <div className="mt-6 flex flex-wrap items-baseline gap-3">
            <span className="font-display text-4xl text-forest-950">{inr(shownPrice)}</span>
            {discount > 0 && (
              <>
                <span className="text-lg text-muted line-through">{inr(shownCompare)}</span>
                <Badge tone="clay">Save {inr(shownCompare - shownPrice)}</Badge>
              </>
            )}
          </div>
          <p className="mt-1.5 text-xs text-muted">Inclusive of applicable GST · Shipping calculated at checkout per maker</p>

          <p className="mt-6 whitespace-pre-line text-[15px] leading-relaxed text-ink/80">{product.description}</p>

          {product.tags?.length > 0 && (
            <div className="mt-5 flex flex-wrap gap-2">
              {product.tags.map((tag) => (
                <Link key={tag} to={`/products?search=${encodeURIComponent(tag)}`} className="rounded-full border border-line bg-cream px-3 py-1 text-xs font-medium text-ink/70 hover:border-forest-900/30">
                  #{tag}
                </Link>
              ))}
            </div>
          )}

          {/* Variant picker */}
          {skus.length > 0 && (
            <div className="mt-8">
              <div className="mb-3 flex items-center justify-between">
                <p className="field-label mb-0">
                  {skus.length > 1 ? 'Choose an option' : 'Option'}
                  {selectedSku && <span className="ml-2 font-normal text-muted">— {selectedSku.title}</span>}
                </p>
                {selectedSku && (
                  <span className={clsx('text-xs font-semibold', canBuy ? (available <= 3 ? 'text-clay-700' : 'text-forest-700') : 'text-red-600')}>
                    {stockLabel(selectedSku)}
                  </span>
                )}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {skus.map((sku) => {
                  const active = selectedSku?.id === sku.id;
                  return (
                    <button
                      key={sku.id}
                      type="button"
                      onClick={() => {
                        setSelectedSkuId(sku.id);
                        setQuantity(1);
                        setAdded(false);
                        setCartError('');
                      }}
                      disabled={!sku.inStock}
                      aria-pressed={active}
                      className={clsx(
                        'rounded-2xl border px-4 py-3 text-left transition-all',
                        active ? 'border-forest-900 bg-forest-950 text-ivory shadow-soft' : 'border-line bg-cream text-ink hover:border-forest-900/40',
                        !sku.inStock && 'cursor-not-allowed opacity-45',
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{sku.title}</span>
                        <span className={clsx('text-sm font-semibold', active ? 'text-clay-300' : 'text-forest-900')}>{inr(sku.price)}</span>
                      </span>
                      <span className={clsx('mt-0.5 block text-[11px]', active ? 'text-ivory/60' : 'text-muted')}>
                        {sku.inStock ? (sku.available <= 3 ? `Only ${sku.available} left` : 'In stock') : 'Sold out'}
                      </span>
                    </button>
                  );
                })}
              </div>
              {attributes.length > 0 && (
                <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 rounded-2xl border border-line bg-cream/70 px-4 py-3 text-sm">
                  {attributes.map(([key, value]) => (
                    <div key={key} className="flex items-baseline gap-2">
                      <dt className="text-xs font-semibold uppercase tracking-wider text-muted">{key}</dt>
                      <dd className="font-medium text-ink">{value}</dd>
                    </div>
                  ))}
                  <div className="flex items-baseline gap-2">
                    <dt className="text-xs font-semibold uppercase tracking-wider text-muted">SKU</dt>
                    <dd className="font-mono text-xs text-ink/80">{selectedSku?.code}</dd>
                  </div>
                </dl>
              )}
            </div>
          )}

          {/* Add to bag */}
          <div className="mt-8 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex h-13 items-center rounded-full border border-line bg-cream">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, Math.min(q, available) - 1))}
                  disabled={!canBuy || effectiveQty <= 1}
                  className="flex h-full w-11 items-center justify-center rounded-l-full text-ink/70 transition-colors hover:bg-sand disabled:opacity-40"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-8 text-center text-sm font-bold" aria-live="polite">
                  {effectiveQty}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(q + 1, Math.min(10, available)))}
                  disabled={!canBuy || effectiveQty >= Math.min(10, available)}
                  className="flex h-full w-11 items-center justify-center rounded-r-full text-ink/70 transition-colors hover:bg-sand disabled:opacity-40"
                  aria-label="Increase quantity"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <Button
                size="lg"
                className="min-w-52 flex-1"
                onClick={handleAdd}
                loading={adding || busySku === selectedSku?.id}
                disabled={!canBuy || adding}
                data-testid="add-to-cart"
              >
                <ShoppingBag className="h-4.5 w-4.5" />
                {canBuy ? (user?.role === 'customer' ? 'Add to bag' : user ? 'Add to bag' : 'Sign in to add to bag') : 'Currently unavailable'}
              </Button>
            </div>

            {added && (
              <Notice
                tone="info"
                action={
                  <Button as={Link} to="/cart" size="sm" variant="primary">
                    View bag <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                }
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Check className="h-4 w-4 text-forest-700" /> Added to your bag — it’s reserved for you once you check out.
                </span>
              </Notice>
            )}
            {cartError && <Notice tone="error">{cartError}</Notice>}
          </div>

          <div className="mt-8 grid gap-3 rounded-2xl border border-line bg-cream/70 p-5 text-sm sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-forest-700" />
              <p className="text-xs leading-relaxed text-ink/75">Payment verified on our server before your order is confirmed.</p>
            </div>
            <div className="flex items-start gap-2.5">
              <Truck className="mt-0.5 h-4.5 w-4.5 shrink-0 text-forest-700" />
              <p className="text-xs leading-relaxed text-ink/75">Tracked dispatch by {product.vendor.businessName}.</p>
            </div>
            <div className="flex items-start gap-2.5">
              <RotateCcw className="mt-0.5 h-4.5 w-4.5 shrink-0 text-forest-700" />
              <p className="text-xs leading-relaxed text-ink/75">Request a refund or raise a dispute from your order page.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Reviews */}
      <section className="mt-16 grid gap-8 lg:grid-cols-[300px_1fr]">
        <div>
          <p className="label-caps mb-2 text-clay-600">Reviews</p>
          <h2 className="text-3xl text-forest-950">What buyers say</h2>
          {ratingCount > 0 ? (
            <>
              <div className="mt-4 flex items-end gap-3">
                <span className="font-display text-5xl leading-none text-forest-950">{Number(product.ratingAverage).toFixed(1)}</span>
                <StarRating value={product.ratingAverage} size={18} />
              </div>
              <p className="mt-1 text-xs text-muted">Based on {ratingCount} verified {ratingCount === 1 ? 'review' : 'reviews'}</p>
              <div className="mt-5 space-y-2">
                {[5, 4, 3, 2, 1].map((star) => {
                  const count = product.ratingBreakdown?.[star] || 0;
                  return (
                    <div key={star} className="flex items-center gap-3 text-xs">
                      <span className="w-8 font-semibold text-ink/70">{star}★</span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-sand">
                        <div className="h-full rounded-full bg-gold" style={{ width: `${Math.round((count / breakdownTotal) * 100)}%` }} />
                      </div>
                      <span className="w-6 text-right text-muted">{count}</span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-muted">
              This piece hasn’t been reviewed yet. Bought it? Share your thoughts from the order page once it arrives.
            </p>
          )}
        </div>
        <div className="card p-6 sm:p-8">
          {product.reviews?.length ? (
            <div className="space-y-6">
              {product.reviews.map((review) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          ) : (
            <EmptyState icon={BadgeCheck} title="No reviews yet" description="Verified buyers can review this piece after their order is paid." className="py-8" />
          )}
        </div>
      </section>

      {/* Related */}
      {related?.length > 0 && (
        <section className="mt-20">
          <SectionHeading eyebrow="You may also like" title="More from this category" />
          <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
