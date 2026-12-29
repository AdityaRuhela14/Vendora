import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  LayoutDashboard,
  PackagePlus,
  RefreshCw,
  ShieldAlert,
  Store,
  XCircle,
} from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { useCategories } from '../lib/hooks';
import { formatDate, statusOf } from '../lib/format';
import { useAuthStore } from '../store/authStore';
import { toast } from '../store/toastStore';
import { Badge, Button, Checkbox, ErrorState, Field, Input, Notice, PageLoader, StatusBadge, Textarea } from '../components/ui';

const STEPS = [
  { icon: FileText, title: 'Apply in minutes', body: 'Tell us about your business, where you ship from and what you make.' },
  { icon: BadgeCheck, title: 'Get reviewed', body: 'Our team checks every application. Approved accounts become vendors instantly.' },
  { icon: PackagePlus, title: 'List your pieces', body: 'Add products with variants, prices and stock. Listings go live after moderation.' },
  { icon: IndianRupee, title: 'Fulfil & get paid', body: 'Process orders, add tracking, and watch payouts after platform commission.' },
];

const EMPTY_FORM = {
  businessName: '',
  description: '',
  email: '',
  phone: '',
  gstin: '',
  fullName: '',
  line1: '',
  line2: '',
  city: '',
  state: '',
  postalCode: '',
  country: 'India',
  categories: [],
};

function ApplicationForm({ initial, user, categories, onSubmitted }) {
  const rejected = initial?.status === 'rejected';
  const [form, setForm] = useState(() => {
    if (!initial) return { ...EMPTY_FORM, email: user?.email || '', phone: user?.phone || '', fullName: user?.name || '' };
    const addr = initial.address || {};
    return {
      businessName: initial.businessName || '',
      description: initial.description || '',
      email: initial.email || user?.email || '',
      phone: initial.phone || user?.phone || '',
      gstin: initial.gstin || '',
      fullName: addr.fullName || user?.name || '',
      line1: addr.line1 || '',
      line2: addr.line2 || '',
      city: addr.city || '',
      state: addr.state || '',
      postalCode: addr.postalCode || '',
      country: addr.country || 'India',
      categories: (initial.categories || []).map((c) => (typeof c === 'string' ? c : c.id)).filter(Boolean),
    };
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const toggleCategory = (id) =>
    setForm((prev) => ({
      ...prev,
      categories: prev.categories.includes(id) ? prev.categories.filter((c) => c !== id) : prev.categories.length >= 8 ? prev.categories : [...prev.categories, id],
    }));

  const validate = () => {
    const next = {};
    if (form.businessName.trim().length < 2) next.businessName = 'Business name is required';
    if (form.description.trim().length < 20) next.description = 'Please write at least 20 characters about your business';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) next.email = 'Enter a valid email address';
    if (!/^[+]?[0-9][0-9\s\-()]{6,19}$/.test(form.phone.trim())) next.phone = 'Enter a valid phone number';
    if (form.gstin.trim() && !/^[0-9A-Za-z]{15}$/.test(form.gstin.trim())) next.gstin = 'GSTIN must be 15 alphanumeric characters (or leave blank)';
    if (form.fullName.trim().length < 1) next.fullName = 'Contact person is required';
    if (form.line1.trim().length < 1) next.line1 = 'Address line 1 is required';
    if (form.city.trim().length < 1) next.city = 'City is required';
    if (form.state.trim().length < 1) next.state = 'State is required';
    if (!/^[A-Za-z0-9 -]{3,12}$/.test(form.postalCode.trim())) next.postalCode = 'Enter a valid postal code';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setServerError('');
    if (!validate()) {
      setServerError('Please fix the highlighted fields and try again.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        businessName: form.businessName.trim(),
        description: form.description.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        address: {
          fullName: form.fullName.trim(),
          phone: form.phone.trim(),
          line1: form.line1.trim(),
          line2: form.line2.trim(),
          city: form.city.trim(),
          state: form.state.trim(),
          postalCode: form.postalCode.trim(),
          country: form.country.trim() || 'India',
        },
        categories: form.categories,
      };
      await api.post('/vendor/apply', payload);
      toast.success(rejected ? 'Your application has been resubmitted for review.' : 'Application submitted! Our team will review it shortly.', 'Application received');
      onSubmitted();
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not submit your application. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  const err = (key) => (errors[key] ? <p className="mt-1 text-xs font-medium text-red-600">{errors[key]}</p> : null);

  return (
    <form onSubmit={handleSubmit} className="card p-6 sm:p-8" noValidate data-testid="vendor-application-form">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="label-caps text-clay-600">{rejected ? 'Re-apply' : 'Vendor application'}</p>
          <h2 className="mt-1 text-3xl text-forest-950">{rejected ? 'Update and resubmit' : 'Tell us about your business'}</h2>
        </div>
        {rejected && <Badge tone="red">Previous application not approved</Badge>}
      </div>

      {rejected && initial.rejectionReason && (
        <Notice tone="warn" title="Reason from our review team" className="mt-5">
          {initial.rejectionReason}
        </Notice>
      )}
      {serverError && (
        <Notice tone="error" className="mt-5">
          {serverError}
        </Notice>
      )}

      <div className="mt-6 space-y-5">
        <Field label="Business name" htmlFor="businessName" required hint="This is the name shoppers will see on your storefront.">
          <Input id="businessName" value={form.businessName} onChange={set('businessName')} placeholder="e.g. Aranya Botanicals" maxLength={120} aria-invalid={Boolean(errors.businessName)} />
          {err('businessName')}
        </Field>

        <Field label="About your business" htmlFor="description" required hint="At least 20 characters. Share your craft, materials and what makes your studio special.">
          <Textarea id="description" value={form.description} onChange={set('description')} rows={4} placeholder="We are a small-batch studio making cold-processed soaps with locally sourced botanicals…" maxLength={3000} aria-invalid={Boolean(errors.description)} />
          {err('description')}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business email" htmlFor="vendor-email" required>
            <Input id="vendor-email" type="email" value={form.email} onChange={set('email')} placeholder="hello@yourstudio.in" aria-invalid={Boolean(errors.email)} />
            {err('email')}
          </Field>
          <Field label="Business phone" htmlFor="vendor-phone" required>
            <Input id="vendor-phone" value={form.phone} onChange={set('phone')} placeholder="+91 98765 43210" aria-invalid={Boolean(errors.phone)} />
            {err('phone')}
          </Field>
        </div>

        <Field label="GSTIN (optional)" htmlFor="gstin" hint="15-character GST identification number, if you are registered.">
          <Input id="gstin" value={form.gstin} onChange={set('gstin')} placeholder="27ABCDE1234F1Z5" maxLength={15} className="uppercase" />
          {err('gstin')}
        </Field>

        <div className="rounded-2xl border border-line bg-ivory/60 p-5">
          <p className="mb-4 text-sm font-semibold text-forest-950">Pickup address</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Contact person" htmlFor="fullName" required>
              <Input id="fullName" value={form.fullName} onChange={set('fullName')} placeholder="Your full name" />
              {err('fullName')}
            </Field>
            <Field label="Country" htmlFor="country">
              <Input id="country" value={form.country} onChange={set('country')} />
            </Field>
            <Field label="Address line 1" htmlFor="line1" required className="sm:col-span-2">
              <Input id="line1" value={form.line1} onChange={set('line1')} placeholder="Street, building, area" />
              {err('line1')}
            </Field>
            <Field label="Address line 2 (optional)" htmlFor="line2" className="sm:col-span-2">
              <Input id="line2" value={form.line2} onChange={set('line2')} placeholder="Landmark, floor, unit" />
            </Field>
            <Field label="City" htmlFor="city" required>
              <Input id="city" value={form.city} onChange={set('city')} />
              {err('city')}
            </Field>
            <Field label="State" htmlFor="state" required>
              <Input id="state" value={form.state} onChange={set('state')} />
              {err('state')}
            </Field>
            <Field label="PIN code" htmlFor="postalCode" required>
              <Input id="postalCode" value={form.postalCode} onChange={set('postalCode')} placeholder="400001" />
              {err('postalCode')}
            </Field>
          </div>
        </div>

        <div>
          <p className="field-label">Categories you plan to sell in</p>
          <p className="mb-3 text-xs text-muted">Optional — choose up to 8. Helps our review team and shapes your storefront discovery.</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => {
              const active = form.categories.includes(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => toggleCategory(category.id)}
                  aria-pressed={active}
                  className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                    active ? 'border-forest-900 bg-forest-900 text-ivory' : 'border-line bg-cream text-ink/70 hover:border-forest-900/30'
                  }`}
                >
                  {category.name}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-line/70 pt-5">
          <Button type="submit" size="lg" loading={submitting} data-testid="submit-application">
            {rejected ? 'Resubmit application' : 'Submit application'} <ArrowRight className="h-4 w-4" />
          </Button>
          <p className="text-xs text-muted">We review applications within 1–2 business days.</p>
        </div>
      </div>
    </form>
  );
}

function GuestHero() {
  return (
    <>
      <div className="relative overflow-hidden rounded-[2rem] border border-clay-100 bg-clay-50 px-6 py-12 sm:px-12 lg:px-16">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-clay-200/50 blur-3xl" aria-hidden="true" />
        <div className="relative max-w-3xl">
          <p className="label-caps mb-3 text-clay-700">Sell on Vendora</p>
          <h1 className="text-4xl leading-[1.05] text-forest-950 sm:text-[52px]">
            Your craft deserves a <span className="italic text-clay-600">beautiful shelf</span>.
          </h1>
          <p className="mt-5 max-w-2xl text-[16px] leading-relaxed text-ink/75">
            Vendora is home to independent makers who care about materials, process and people. Join a marketplace with
            honest stock, verified payments, clear payouts and a dashboard that stays out of your way.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button as={Link} to="/login?next=/sell" size="lg">
              Sign in to apply <ArrowRight className="h-4 w-4" />
            </Button>
            <Button as={Link} to="/register?next=/sell" size="lg" variant="secondary">
              New here? Create an account
            </Button>
          </div>
          <p className="mt-4 text-xs text-muted">Any Vendora account can apply — once approved, it becomes a vendor account automatically.</p>
        </div>
      </div>

      <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map((step, index) => (
          <div key={step.title} className="card p-6">
            <div className="flex items-center justify-between">
              <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-forest-900 text-ivory">
                <step.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="font-display text-3xl text-forest-900/15">0{index + 1}</span>
            </div>
            <h3 className="mt-4 font-display text-xl text-forest-950">{step.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{step.body}</p>
          </div>
        ))}
      </div>

      <div className="mt-10 grid gap-5 rounded-[2rem] border border-line bg-cream p-6 sm:p-10 lg:grid-cols-3">
        {[
          { title: 'Transparent commission', body: 'A simple platform commission is deducted per fulfilled order — you see it before it happens, alongside your payout for every order.' },
          { title: 'Your stock stays yours', body: 'Units are only reserved during checkout. Reservations expire automatically and are released back to your inventory.' },
          { title: 'Fair, documented decisions', body: 'Refund requests and disputes are reviewed by our team. Refunds are always capped at what the customer actually paid.' },
        ].map((item) => (
          <div key={item.title}>
            <CheckCircle2 className="h-5 w-5 text-forest-700" aria-hidden="true" />
            <h3 className="mt-3 font-display text-xl text-forest-950">{item.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">{item.body}</p>
          </div>
        ))}
      </div>
    </>
  );
}

export default function SellPage() {
  const { user, vendor, refreshMe } = useAuthStore();
  const queryClient = useQueryClient();
  const { data: categories = [] } = useCategories();
  const [refreshing, setRefreshing] = useState(false);

  const { data: application, isLoading, error, refetch } = useQuery({
    queryKey: ['vendor-application'],
    queryFn: async () => unwrap(await api.get('/vendor/application')).application,
    enabled: Boolean(user),
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refetch(), refreshMe()]);
      queryClient.invalidateQueries({ queryKey: ['vendor-application'] });
      toast.info('Status refreshed.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSubmitted = () => {
    queryClient.invalidateQueries({ queryKey: ['vendor-application'] });
  };

  if (!user) {
    return (
      <div className="container-page py-8 lg:py-12">
        <GuestHero />
      </div>
    );
  }

  const status = application?.status || vendor?.status || null;

  return (
    <div className="container-page py-8 lg:py-12">
      <div className="mb-8 max-w-2xl">
        <p className="label-caps mb-2 text-clay-600">Vendor studio</p>
        <h1 className="text-4xl leading-tight text-forest-950 sm:text-5xl">Sell on Vendora</h1>
        <p className="mt-3 text-[15.5px] leading-relaxed text-muted">Apply to become a vendor, or check the status of your application below.</p>
      </div>

      {isLoading ? (
        <PageLoader label="Checking your application…" />
      ) : error ? (
        <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
          <div>
            {status === 'approved' && application ? (
              <div className="card p-8">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-forest-900 text-ivory">
                  <Store className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-3xl text-forest-950">{application.businessName} is live!</h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
                  Your vendor account is approved. Head to your studio to add products, manage stock and start fulfilling
                  orders. New listings are reviewed by our team before they appear publicly.
                </p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <Button as={Link} to="/vendor" size="lg">
                    <LayoutDashboard className="h-4 w-4" /> Open vendor studio
                  </Button>
                  <Button as={Link} to={`/vendors/${application.slug}`} size="lg" variant="secondary">
                    View public storefront
                  </Button>
                </div>
              </div>
            ) : status === 'pending' && application ? (
              <div className="card p-8" data-testid="application-pending">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="label-caps text-clay-600">Application status</p>
                    <h2 className="mt-1 text-3xl text-forest-950">Under review</h2>
                  </div>
                  <StatusBadge meta={statusOf('vendor', 'pending')} />
                </div>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                  Thanks, {application.businessName}! Our team is reviewing your application. You’ll receive a notification
                  as soon as a decision is made — usually within 1–2 business days.
                </p>
                <dl className="mt-6 grid gap-4 rounded-2xl border border-line bg-ivory/60 p-5 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="label-caps text-muted">Business</dt>
                    <dd className="mt-1 font-medium text-ink">{application.businessName}</dd>
                  </div>
                  <div>
                    <dt className="label-caps text-muted">Submitted</dt>
                    <dd className="mt-1 font-medium text-ink">{formatDate(application.createdAt)}</dd>
                  </div>
                  <div>
                    <dt className="label-caps text-muted">Contact</dt>
                    <dd className="mt-1 font-medium text-ink">{application.email} · {application.phone}</dd>
                  </div>
                  <div>
                    <dt className="label-caps text-muted">Pickup city</dt>
                    <dd className="mt-1 font-medium text-ink">{application.address?.city}, {application.address?.state}</dd>
                  </div>
                </dl>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button variant="secondary" onClick={refresh} loading={refreshing}>
                    <RefreshCw className="h-4 w-4" /> Refresh status
                  </Button>
                  <Button as={Link} to="/products" variant="ghost">
                    Keep shopping
                  </Button>
                </div>
                <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Already approved in another tab? Click “Refresh status” to reload your account permissions.
                </p>
              </div>
            ) : status === 'suspended' && application ? (
              <div className="card p-8">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-3xl text-forest-950">Your store is suspended</h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
                  {application.businessName} is temporarily unavailable on the marketplace. Existing orders and payouts are
                  unaffected.
                </p>
                {application.suspensionReason && (
                  <Notice tone="warn" title="Reason" className="mt-5">
                    {application.suspensionReason}
                  </Notice>
                )}
                <p className="mt-5 text-sm text-muted">
                  Please contact{' '}
                  <a href="mailto:support@vendora.test" className="font-semibold text-forest-800 underline-offset-2 hover:underline">
                    support@vendora.test
                  </a>{' '}
                  if you believe this is a mistake.
                </p>
              </div>
            ) : (
              <>
                {status === 'rejected' && <Notice tone="error" title="Application not approved" className="mb-5">See the reviewer’s note below, make the changes and resubmit.</Notice>}
                <ApplicationForm key={application ? `${application.id}-${application.updatedAt}` : 'new'} initial={application || null} user={user} categories={categories} onSubmitted={handleSubmitted} />
              </>
            )}
          </div>

          <aside className="space-y-4">
            <div className="card p-6">
              <p className="label-caps text-muted">How it works</p>
              <ol className="mt-4 space-y-4">
                {STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-forest-50 text-xs font-bold text-forest-800">{index + 1}</span>
                    <div>
                      <p className="text-sm font-semibold text-forest-950">{step.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="rounded-2xl border border-line bg-cream p-5 text-xs leading-relaxed text-muted">
              <p className="mb-1.5 font-semibold text-forest-950">What you’ll need</p>
              <ul className="space-y-1.5">
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" /> A business name and a short description</li>
                <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-700" /> A valid pickup address and phone number</li>
                <li className="flex gap-2"><XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" /> GSTIN is optional</li>
              </ul>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
