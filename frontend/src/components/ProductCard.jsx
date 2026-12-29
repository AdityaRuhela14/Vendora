import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { SafeImage, Skeleton, StarRating } from './ui';
import { inr } from '../lib/format';

export function discountPercent(price, compareAtPrice) {
  if (!compareAtPrice || compareAtPrice <= price) return 0;
  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}

export default function ProductCard({ product, className }) {
  const discount = discountPercent(product.minPrice, product.compareAtPrice);
  const hasRange = product.maxPrice > product.minPrice;
  return (
    <Link to={`/products/${product.slug}`} className={clsx('group flex flex-col', className)} data-testid="product-card">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-sand">
        <SafeImage
          src={product.image}
          alt={product.name}
          className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
        />
        {discount > 0 && (
          <span className="absolute left-3 top-3 rounded-full bg-cream/95 px-2.5 py-1 text-[11px] font-semibold text-clay-700 shadow-soft">
            −{discount}%
          </span>
        )}
        {!product.inStock && (
          <span className="absolute inset-x-0 bottom-0 bg-forest-950/70 py-2 text-center text-[11px] font-semibold uppercase tracking-[0.16em] text-ivory">
            Sold out
          </span>
        )}
      </div>
      <div className="mt-3.5 flex flex-1 flex-col">
        {product.vendor?.businessName && <p className="label-caps text-[10px] text-clay-600">{product.vendor.businessName}</p>}
        <h3 className="mt-1 font-display text-[17px] leading-snug text-forest-950 transition-colors group-hover:text-forest-700">{product.name}</h3>
        <div className="mt-2 flex flex-wrap items-baseline gap-2">
          <span className="text-[15px] font-semibold text-forest-950">
            {hasRange ? `From ${inr(product.minPrice)}` : inr(product.minPrice)}
          </span>
          {discount > 0 && <span className="text-xs text-muted line-through">{inr(product.compareAtPrice)}</span>}
        </div>
        {product.ratingCount > 0 && <StarRating value={product.ratingAverage} count={product.ratingCount} className="mt-1.5" />}
      </div>
    </Link>
  );
}

export function ProductGridSkeleton({ count = 8 }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[4/5] w-full rounded-2xl" />
          <Skeleton className="mt-3.5 h-3 w-20" />
          <Skeleton className="mt-2 h-4 w-11/12" />
          <Skeleton className="mt-2 h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}
