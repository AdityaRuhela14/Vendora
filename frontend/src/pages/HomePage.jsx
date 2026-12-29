import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Boxes,
  CreditCard,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import { api, unwrap } from '../lib/api';
import { useCategories } from '../lib/hooks';
import { inr } from '../lib/format';
import { Button, SafeImage, SectionHeading, Skeleton, StarRating } from '../components/ui';
import ProductCard, { ProductGridSkeleton } from '../components/ProductCard';

function HeroTile({ product, className, alt = false }) {
  if (!product) return <Skeleton className={className} />;
  return (
    <Link
      to={`/products/${product.slug}`}
      className={`group relative block overflow-hidden rounded-3xl bg-sand shadow-soft ${className}`}
    >
      <SafeImage
        src={product.image}
        alt={product.name}
        className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.05]"
      />
      <div className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-2 rounded-2xl bg-cream/92 px-3.5 py-2.5 backdrop-blur-sm">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-forest-950">{product.name}</p>
          <p className="text-[11px] text-muted">{product.vendor?.businessName || 'Independent maker'}</p>
        </div>
        {!alt && <span className="shrink-0 text-[13px] font-semibold text-forest-900">{inr(product.minPrice)}</span>}
      </div>
    </Link>
  );
}

export default function HomePage() {
  const { data: categories = [], isLoading: categoriesLoading } = useCategories();
  const { data: featured, isLoading: featuredLoading } = useQuery({
    queryKey: ['home-featured'],
    queryFn: async () => unwrap(await api.get('/products', { params: { sort: 'popular', limit: 8 } })),
    staleTime: 60000,
  });
  const { data: vendorData, isLoading: vendorsLoading } = useQuery({
    queryKey: ['home-vendors'],
    queryFn: async () => unwrap(await api.get('/vendors', { params: { sort: 'rating', limit: 4 } })),
    staleTime: 60000,
  });

  const products = featured?.products || [];
  const vendors = vendorData?.vendors || [];

  return (
    <div>
      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-32 -top-24 h-[420px] w-[420px] rounded-full bg-clay-100/70 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute -left-40 top-40 h-[380px] w-[380px] rounded-full bg-forest-100/70 blur-3xl" aria-hidden="true" />

        <div className="container-page relative grid items-center gap-12 pb-14 pt-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:pb-24 lg:pt-16">
          <div className="animate-rise">
            <p className="label-caps inline-flex items-center gap-2 rounded-full border border-line bg-cream px-3.5 py-1.5 text-forest-800">
              <Sparkles className="h-3.5 w-3.5 text-clay-600" aria-hidden="true" />
              Independent makers · Considered objects
            </p>
            <h1 className="mt-6 font-display text-[42px] font-medium leading-[1.04] tracking-tight text-forest-950 sm:text-6xl lg:text-[68px]">
              Objects with a story, from the people who{' '}
              <span className="relative whitespace-nowrap italic text-clay-600">
                make them
                <svg className="absolute -bottom-2 left-0 h-2.5 w-full text-clay-300" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M2 9C48 2 150 1 198 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
              </span>
              .
            </h1>
            <p className="mt-7 max-w-xl text-[16.5px] leading-relaxed text-muted">
              Vendora brings together small studios and independent makers — hand-thrown ceramics, slow fashion, natural
              apothecary and pieces for the home. Fair pricing, honest materials, and a checkout that keeps stock honest.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button as={Link} to="/products" size="lg">
                Explore the collection <ArrowRight className="h-4 w-4" />
              </Button>
              <Button as={Link} to="/vendors" size="lg" variant="secondary">
                Meet the makers
              </Button>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6">
              <div>
                <dt className="label-caps text-muted">Curated pieces</dt>
                <dd className="mt-1 font-display text-3xl text-forest-950">{featured?.total ?? '—'}</dd>
              </div>
              <div>
                <dt className="label-caps text-muted">Categories</dt>
                <dd className="mt-1 font-display text-3xl text-forest-950">{categories.length || '—'}</dd>
              </div>
              <div>
                <dt className="label-caps text-muted">Independent makers</dt>
                <dd className="mt-1 font-display text-3xl text-forest-950">{vendorData?.total ?? '—'}</dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:gap-5">
            <div className="space-y-4 pt-10 sm:space-y-5 sm:pt-14">
              {featuredLoading ? (
                <>
                  <Skeleton className="aspect-[4/5] rounded-3xl" />
                  <Skeleton className="aspect-square rounded-3xl" />
                </>
              ) : (
                <>
                  <HeroTile product={products[0]} className="aspect-[4/5]" />
                  <HeroTile product={products[2]} className="aspect-square" alt />
                </>
              )}
            </div>
            <div className="space-y-4 sm:space-y-5">
              {featuredLoading ? (
                <>
                  <Skeleton className="aspect-[3/4] rounded-3xl" />
                  <Skeleton className="h-28 rounded-3xl" />
                </>
              ) : (
                <>
                  <HeroTile product={products[1]} className="aspect-[3/4]" />
                  <div className="rounded-3xl bg-forest-900 p-5 text-ivory shadow-lift">
                    <ShieldCheck className="h-5 w-5 text-clay-300" aria-hidden="true" />
                    <p className="mt-3 font-display text-[19px] leading-snug">Stock reserved while you pay.</p>
                    <p className="mt-1.5 text-xs leading-relaxed text-ivory/65">
                      No double-selling, no surprise cancellations — ever.
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- Categories */}
      <section className="border-y border-line bg-cream/70 py-14">
        <div className="container-page">
          <SectionHeading
            eyebrow="Browse by craft"
            title="Find your next considered thing"
            description="Every category is curated by real makers — no dropshipped filler, no endless scroll."
            action={
              <Button as={Link} to="/products" variant="ghost" size="sm">
                View everything <ArrowUpRight className="h-4 w-4" />
              </Button>
            }
          />
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {categoriesLoading
              ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44 rounded-3xl" />)
              : categories.slice(0, 8).map((category) => (
                  <Link
                    key={category.id}
                    to={`/products?category=${encodeURIComponent(category.slug)}`}
                    className="group relative flex h-44 flex-col justify-end overflow-hidden rounded-3xl bg-sand p-5"
                  >
                    <SafeImage
                      src={category.imageUrl}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover opacity-80 transition-transform duration-700 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-forest-950/85 via-forest-950/25 to-transparent" aria-hidden="true" />
                    <div className="relative">
                      <p className="font-display text-[22px] leading-tight text-ivory">{category.name}</p>
                      <p className="mt-0.5 text-xs font-medium text-ivory/70">
                        {category.productCount} {category.productCount === 1 ? 'piece' : 'pieces'}
                      </p>
                    </div>
                    <span className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-cream/90 text-forest-900 opacity-0 transition-all duration-300 group-hover:opacity-100">
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </Link>
                ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ Featured */}
      <section className="container-page py-16 lg:py-20">
        <SectionHeading
          eyebrow="This week's edit"
          title="Loved by the Vendora community"
          description="The pieces people keep coming back to — rated and reviewed by verified buyers."
          action={
            <Button as={Link} to="/products?sort=popular" variant="secondary" size="sm">
              Shop bestsellers <ArrowRight className="h-4 w-4" />
            </Button>
          }
        />
        <div className="mt-10">
          {featuredLoading ? (
            <ProductGridSkeleton count={8} />
          ) : products.length === 0 ? (
            <div className="card px-6 py-14 text-center">
              <p className="font-display text-2xl text-forest-950">The shelves are being restocked</p>
              <p className="mt-2 text-sm text-muted">New pieces from independent makers are on their way. Check back soon.</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* -------------------------------------------------------- Value props */}
      <section className="bg-forest-950 py-16 text-ivory lg:py-20">
        <div className="container-page">
          <div className="max-w-2xl">
            <p className="label-caps mb-2 text-clay-300">Built to be trusted</p>
            <h2 className="text-3xl leading-[1.1] text-ivory sm:text-4xl">A marketplace that respects your money and your time.</h2>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: CreditCard, title: 'Secure Razorpay checkout', body: 'UPI, cards, netbanking and wallets. Payments are verified on our server before an order is confirmed.' },
              { icon: Boxes, title: 'Stock held while you pay', body: 'Every checkout reserves your items atomically, so the last piece is yours the moment you claim it.' },
              { icon: RotateCcw, title: 'Fair refunds & disputes', body: 'Request a refund or raise a dispute per maker. Refunds are capped at what you actually paid.' },
              { icon: BadgeCheck, title: 'Moderated makers', body: 'Every vendor is reviewed by our team, and new product listings are checked before they go live.' },
            ].map((item) => (
              <div key={item.title} className="rounded-3xl border border-forest-800/70 bg-forest-900/60 p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ivory/10 text-clay-300">
                  <item.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-xl text-ivory">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ivory/65">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- Makers */}
      <section className="container-page py-16 lg:py-20">
        <SectionHeading
          eyebrow="Meet the makers"
          title="Small studios, big care"
          description="Every order supports an independent business directly. Get to know the people behind the pieces."
          action={
            <Button as={Link} to="/vendors" variant="secondary" size="sm">
              All makers <ArrowRight className="h-4 w-4" />
            </Button>
          }
        />
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {vendorsLoading
            ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-64 rounded-3xl" />)
            : vendors.map((vendor) => (
                <Link
                  key={vendor.id}
                  to={`/vendors/${vendor.slug}`}
                  className="group card overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-lift"
                >
                  <div className="relative h-28 overflow-hidden bg-sand">
                    <SafeImage
                      src={vendor.bannerUrl}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                  </div>
                  <div className="px-5 pb-5">
                    <div className="-mt-7 flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border-4 border-cream bg-forest-900 font-display text-lg font-semibold text-ivory">
                      {vendor.logoUrl ? <SafeImage src={vendor.logoUrl} alt="" className="h-full w-full object-cover" /> : vendor.businessName.slice(0, 1)}
                    </div>
                    <h3 className="mt-3 font-display text-xl text-forest-950 group-hover:text-forest-700">{vendor.businessName}</h3>
                    <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-muted">{vendor.description}</p>
                    <div className="mt-3 flex items-center justify-between">
                      <StarRating value={vendor.ratingAverage} showValue count={vendor.ratingCount} />
                      <span className="text-xs font-medium text-forest-800">{vendor.productCount} pieces</span>
                    </div>
                  </div>
                </Link>
              ))}
          {!vendorsLoading && vendors.length === 0 && (
            <p className="col-span-full rounded-3xl border border-dashed border-line px-6 py-12 text-center text-sm text-muted">
              Our first makers are setting up shop. Check back shortly.
            </p>
          )}
        </div>
      </section>

      {/* --------------------------------------------------------- Seller CTA */}
      <section className="container-page pb-4">
        <div className="relative overflow-hidden rounded-[2rem] border border-clay-100 bg-clay-50 px-6 py-12 sm:px-12 lg:px-16 lg:py-16">
          <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-clay-200/50 blur-2xl" aria-hidden="true" />
          <div className="relative grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
            <div>
              <p className="label-caps mb-2 text-clay-700">For makers & small businesses</p>
              <h2 className="max-w-2xl text-3xl leading-[1.08] text-forest-950 sm:text-[42px]">
                Bring your craft to a marketplace that treats it with respect.
              </h2>
              <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink/70">
                Apply in a few minutes. Once approved, list products with variants, manage inventory in real time, fulfil
                orders and track payouts from one calm dashboard.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
              <Button as={Link} to="/sell" size="lg" variant="accent" className="justify-between">
                Apply to sell <Store className="h-4 w-4" />
              </Button>
              <Button as={Link} to="/register?next=/sell" size="lg" variant="secondary" className="justify-between">
                Create an account <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
