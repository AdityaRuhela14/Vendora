import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, ImagePlus, Save, Store, Trash2, UploadCloud } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { useCategories } from '../../lib/hooks';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import { Button, Checkbox, ErrorState, Field, Input, Notice, PageLoader, SafeImage, Textarea } from '../../components/ui';
import { uploadImageFiles } from '../../components/ImageUploader';

const PHONE_RE = /^[+]?[0-9][0-9\s\-()]{6,19}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function SingleImageField({ label, hint, value, onChange, folder, aspect = 'aspect-video' }) {
  const [uploading, setUploading] = useState(false);

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const [uploaded] = await uploadImageFiles([file], folder);
      if (uploaded?.url) {
        onChange(uploaded.url);
        toast.success(`${label} uploaded — save your storefront to apply it.`);
      }
    } catch (error) {
      toast.error(apiErrorMessage(error, 'Could not upload that image.'));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div>
      <p className="field-label">{label}</p>
      <div className={clsx('mt-1 overflow-hidden rounded-2xl border border-dashed border-line bg-ivory', aspect)}>
        {value ? (
          <SafeImage src={value} alt={`${label} preview`} className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-muted">
            <ImagePlus className="h-6 w-6 text-forest-900/25" aria-hidden="true" />
            No image yet
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-cream px-4 text-[13px] font-semibold text-forest-900 transition-colors hover:border-forest-900/30">
          <UploadCloud className="h-3.5 w-3.5" /> {uploading ? 'Uploading…' : value ? 'Replace image' : 'Upload image'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} disabled={uploading} aria-label={`Upload ${label}`} />
        </label>
        {value && (
          <Button variant="ghost" size="xs" onClick={() => onChange('')}>
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </div>
  );
}

function StorefrontForm({ vendor, categories }) {
  const queryClient = useQueryClient();
  const refreshMe = useAuthStore((state) => state.refreshMe);

  const initial = useMemo(
    () => ({
      businessName: vendor.businessName || '',
      description: vendor.description || '',
      email: vendor.email || '',
      phone: vendor.phone || '',
      logoUrl: vendor.logoUrl || '',
      bannerUrl: vendor.bannerUrl || '',
      address: {
        fullName: vendor.address?.fullName || '',
        phone: vendor.address?.phone || '',
        line1: vendor.address?.line1 || '',
        line2: vendor.address?.line2 || '',
        city: vendor.address?.city || '',
        state: vendor.address?.state || '',
        postalCode: vendor.address?.postalCode || '',
        country: vendor.address?.country || 'India',
      },
      categories: (vendor.categories || []).map((category) => (typeof category === 'string' ? category : category.id)),
    }),
    [vendor],
  );

  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const setField = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));
  const setAddress = (key) => (event) => setForm((prev) => ({ ...prev, address: { ...prev.address, [key]: event.target.value } }));

  const toggleCategory = (id, checked) => {
    setForm((prev) => {
      const current = new Set(prev.categories);
      if (checked) current.add(id);
      else current.delete(id);
      return { ...prev, categories: [...current] };
    });
  };

  const buildDiff = () => {
    const diff = {};
    for (const key of ['businessName', 'description', 'email', 'phone', 'logoUrl', 'bannerUrl']) {
      const next = form[key].trim();
      if (next !== (initial[key] || '')) diff[key] = next;
    }
    const addressDiff = {};
    for (const key of Object.keys(initial.address)) {
      const next = form.address[key].trim();
      if (next !== (initial.address[key] || '')) addressDiff[key] = next;
    }
    if (Object.keys(addressDiff).length) diff.address = addressDiff;
    const sortedNext = [...form.categories].sort().join(',');
    const sortedInitial = [...initial.categories].sort().join(',');
    if (sortedNext !== sortedInitial) diff.categories = form.categories;
    return diff;
  };

  const validate = () => {
    const next = {};
    if (form.businessName.trim().length < 2) next.businessName = 'Business name must be at least 2 characters';
    if (form.description.trim().length < 20) next.description = 'Describe your store in at least 20 characters';
    if (!EMAIL_RE.test(form.email.trim())) next.email = 'Enter a valid email address';
    if (!PHONE_RE.test(form.phone.trim())) next.phone = 'Enter a valid phone number';
    for (const key of ['fullName', 'phone', 'line1', 'city', 'state', 'postalCode', 'country']) {
      if (!form.address[key].trim()) next[`address.${key}`] = 'This field is required';
    }
    if (form.address.phone.trim() && !PHONE_RE.test(form.address.phone.trim())) next['address.phone'] = 'Enter a valid phone number';
    if (form.categories.length > 8) next.categories = 'Choose up to 8 categories';
    return next;
  };

  const save = async (event) => {
    event.preventDefault();
    setServerError('');
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setServerError('Please fix the highlighted fields before saving.');
      return;
    }
    const diff = buildDiff();
    if (Object.keys(diff).length === 0) {
      toast.info('Nothing has changed yet.');
      return;
    }
    setSaving(true);
    try {
      const { vendor: updated } = unwrap(await api.patch('/vendor/profile', diff));
      toast.success(updated.slug ? 'Storefront updated. Your public page reflects the changes immediately.' : 'Storefront updated.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['vendor-profile'] }),
        queryClient.invalidateQueries({ queryKey: ['vendor-analytics'] }),
        refreshMe(),
      ]);
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save your storefront.'));
    } finally {
      setSaving(false);
    }
  };

  const dirty = Object.keys(buildDiff()).length > 0;
  const addressError = (key) => errors[`address.${key}`];

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {serverError && <Notice tone="error">{serverError}</Notice>}

      <div className="grid gap-6 xl:grid-cols-[1fr_330px]">
        <div className="space-y-6">
          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Store identity</h2>
            <p className="mt-1 text-xs text-muted">This is what shoppers see on your public storefront and on every product you sell.</p>
            <div className="mt-5 space-y-4">
              <Field label="Business / store name" htmlFor="vendor-business-name" required error={errors.businessName}>
                <Input id="vendor-business-name" value={form.businessName} onChange={setField('businessName')} maxLength={120} />
              </Field>
              <Field
                label="About your store"
                htmlFor="vendor-description"
                required
                error={errors.description}
                hint={`${form.description.trim().length}/3000 characters · at least 20. Share your craft, materials, process and values.`}
              >
                <Textarea id="vendor-description" rows={7} value={form.description} onChange={setField('description')} maxLength={3000} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Public contact email" htmlFor="vendor-email" required error={errors.email}>
                  <Input id="vendor-email" type="email" value={form.email} onChange={setField('email')} maxLength={160} autoComplete="email" />
                </Field>
                <Field label="Public contact phone" htmlFor="vendor-phone" required error={errors.phone}>
                  <Input id="vendor-phone" value={form.phone} onChange={setField('phone')} maxLength={20} autoComplete="tel" />
                </Field>
              </div>
              {vendor.gstin && (
                <p className="rounded-2xl border border-line bg-ivory/60 px-4 py-3 text-xs text-muted">
                  GSTIN on file: <span className="font-mono font-semibold text-ink/80">{vendor.gstin}</span>. Contact support if this needs to change.
                </p>
              )}
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Branding</h2>
            <p className="mt-1 text-xs text-muted">Upload a logo and a wide banner (JPEG, PNG or WebP up to 5 MB each).</p>
            <div className="mt-5 grid gap-6 sm:grid-cols-[160px_1fr]">
              <SingleImageField
                label="Logo"
                value={form.logoUrl}
                onChange={(url) => setForm((prev) => ({ ...prev, logoUrl: url }))}
                folder="vendors"
                aspect="aspect-square"
                hint="Square works best. Shown on your storefront and product cards."
              />
              <SingleImageField
                label="Banner"
                value={form.bannerUrl}
                onChange={(url) => setForm((prev) => ({ ...prev, bannerUrl: url }))}
                folder="vendors"
                aspect="aspect-[16/6]"
                hint="Wide image (about 16:6). Shown at the top of your storefront."
              />
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Business address</h2>
            <p className="mt-1 text-xs text-muted">Used for invoices, tax records and return pickups. Not displayed publicly.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Contact full name" htmlFor="vendor-addr-fullname" required error={addressError('fullName')}>
                <Input id="vendor-addr-fullname" value={form.address.fullName} onChange={setAddress('fullName')} maxLength={100} />
              </Field>
              <Field label="Contact phone" htmlFor="vendor-addr-phone" required error={addressError('phone')}>
                <Input id="vendor-addr-phone" value={form.address.phone} onChange={setAddress('phone')} maxLength={20} />
              </Field>
              <Field label="Address line 1" htmlFor="vendor-addr-line1" required error={addressError('line1')} className="sm:col-span-2">
                <Input id="vendor-addr-line1" value={form.address.line1} onChange={setAddress('line1')} maxLength={200} />
              </Field>
              <Field label="Address line 2" htmlFor="vendor-addr-line2" hint="Optional — landmark, suite, floor." className="sm:col-span-2">
                <Input id="vendor-addr-line2" value={form.address.line2} onChange={setAddress('line2')} maxLength={200} />
              </Field>
              <Field label="City" htmlFor="vendor-addr-city" required error={addressError('city')}>
                <Input id="vendor-addr-city" value={form.address.city} onChange={setAddress('city')} maxLength={80} />
              </Field>
              <Field label="State" htmlFor="vendor-addr-state" required error={addressError('state')}>
                <Input id="vendor-addr-state" value={form.address.state} onChange={setAddress('state')} maxLength={80} />
              </Field>
              <Field label="PIN code" htmlFor="vendor-addr-postal" required error={addressError('postalCode')}>
                <Input id="vendor-addr-postal" value={form.address.postalCode} onChange={setAddress('postalCode')} maxLength={12} />
              </Field>
              <Field label="Country" htmlFor="vendor-addr-country" required error={addressError('country')}>
                <Input id="vendor-addr-country" value={form.address.country} onChange={setAddress('country')} maxLength={60} />
              </Field>
            </div>
          </section>
        </div>

        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <section className="card p-5">
            <h2 className="text-lg text-forest-950">Save storefront</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">Changes go live on your public storefront as soon as you save.</p>
            <Button type="submit" className="mt-4 w-full" loading={saving} disabled={!dirty} data-testid="save-storefront">
              <Save className="h-4 w-4" /> Save changes
            </Button>
            {dirty && <p className="mt-3 text-center text-[11px] font-medium text-clay-700">You have unsaved changes.</p>}
            {(vendor.slug || vendor.status === 'approved') && (
              <Button as={Link} to={`/vendors/${vendor.slug}`} variant="secondary" className="mt-2 w-full">
                <ExternalLink className="h-4 w-4" /> View public storefront
              </Button>
            )}
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-2 text-lg text-forest-950">
              <Store className="h-4 w-4 text-clay-600" /> Categories you sell in
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">Pick up to 8 categories so shoppers can discover your store.</p>
            {errors.categories && <p className="mt-2 text-xs font-medium text-red-600">{errors.categories}</p>}
            <div className="mt-3 max-h-80 space-y-2.5 overflow-y-auto pr-1">
              {categories.map((category) => (
                <Checkbox
                  key={category.id}
                  label={category.name}
                  checked={form.categories.includes(category.id)}
                  onChange={(event) => toggleCategory(category.id, event.target.checked)}
                />
              ))}
              {(vendor.categories || [])
                .filter((category) => typeof category !== 'string' && category.id && !categories.some((item) => item.id === category.id))
                .map((category) => (
                  <Checkbox
                    key={category.id}
                    label={`${category.name} (inactive category)`}
                    checked={form.categories.includes(category.id)}
                    onChange={(event) => toggleCategory(category.id, event.target.checked)}
                  />
                ))}
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}

export default function VendorProfilePage() {
  const { data: vendor, isLoading, error, refetch } = useQuery({
    queryKey: ['vendor-profile'],
    queryFn: async () => unwrap(await api.get('/vendor/profile')).vendor,
  });
  const { data: categories = [], isLoading: loadingCategories, error: categoriesError, refetch: refetchCategories } = useCategories();

  return (
    <div className="space-y-6">
      <div>
        <p className="label-caps text-clay-600">Your storefront</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Storefront profile</h1>
        <p className="mt-1.5 text-sm text-muted">Shape how customers experience your brand — your story, contact details, branding and address.</p>
      </div>

      {isLoading || loadingCategories ? (
        <PageLoader label="Loading your storefront…" />
      ) : error ? (
        <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
      ) : categoriesError ? (
        <ErrorState error={apiErrorMessage(categoriesError)} onRetry={refetchCategories} />
      ) : vendor ? (
        <StorefrontForm key={vendor.id} vendor={vendor} categories={categories} />
      ) : null}
    </div>
  );
}
