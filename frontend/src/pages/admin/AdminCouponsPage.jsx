import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BadgePercent, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDate, inr, paiseToRupees, rupeesToPaise, toDateTimeLocal } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, Input, Modal, Notice, PageLoader, Pagination, Select, Tabs, Textarea, useConfirm } from '../../components/ui';
import SearchForm from '../../components/SearchForm';

const TABS = [
  { value: '', label: 'All coupons' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
];

function couponValueLabel(coupon) {
  if (coupon.type === 'percent') {
    return `${coupon.value}% off${coupon.maxDiscount ? ` up to ${inr(coupon.maxDiscount)}` : ''}`;
  }
  return `${inr(coupon.value)} off`;
}

function CouponFormModal({ coupon, vendors, categories, onClose, onSaved }) {
  const isEdit = Boolean(coupon);
  const [form, setForm] = useState(() => {
    if (!isEdit) {
      const expires = new Date();
      expires.setDate(expires.getDate() + 14);
      expires.setHours(23, 59, 0, 0);
      return {
        code: '',
        description: '',
        type: 'percent',
        value: '10',
        maxDiscount: '',
        minOrderAmount: '',
        scope: 'all',
        vendorIds: [],
        categoryIds: [],
        usageLimit: '',
        perUserLimit: '1',
        startsAt: toDateTimeLocal(new Date()),
        expiresAt: toDateTimeLocal(expires),
        isActive: true,
      };
    }
    return {
      code: coupon.code || '',
      description: coupon.description || '',
      type: coupon.type || 'percent',
      value: coupon.type === 'fixed' ? paiseToRupees(coupon.value) : String(coupon.value ?? ''),
      maxDiscount: coupon.maxDiscount ? paiseToRupees(coupon.maxDiscount) : '',
      minOrderAmount: coupon.minOrderAmount ? paiseToRupees(coupon.minOrderAmount) : '',
      scope: coupon.scope || 'all',
      vendorIds: (coupon.vendorIds || []).map(String),
      categoryIds: (coupon.categoryIds || []).map(String),
      usageLimit: coupon.usageLimit == null ? '' : String(coupon.usageLimit),
      perUserLimit: String(coupon.perUserLimit ?? 1),
      startsAt: toDateTimeLocal(coupon.startsAt || new Date()),
      expiresAt: toDateTimeLocal(coupon.expiresAt),
      isActive: Boolean(coupon.isActive),
    };
  });
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field) => (event) => setForm((prev) => ({ ...prev, [field]: field === 'isActive' ? event.target.checked : event.target.value }));

  const toggleId = (field, id, checked) => {
    setForm((prev) => {
      const current = new Set(prev[field]);
      if (checked) current.add(id);
      else current.delete(id);
      return { ...prev, [field]: [...current] };
    });
  };

  const submit = async (event) => {
    event.preventDefault();
    setServerError('');
    const next = {};
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) next.code = 'Use 3–32 characters: letters, numbers, underscore or hyphen';
    const numericValue = Number(form.value);
    if (form.value === '' || !Number.isFinite(numericValue)) next.value = 'Enter a discount value';
    else if (form.type === 'percent' && (!Number.isInteger(numericValue) || numericValue < 1 || numericValue > 90)) next.value = 'Percent discount must be a whole number from 1 to 90';
    else if (form.type === 'fixed' && rupeesToPaise(form.value) < 100) next.value = 'Fixed discount must be at least ₹1';
    if (form.maxDiscount !== '' && (rupeesToPaise(form.maxDiscount) < 0 || form.maxDiscount === '')) next.maxDiscount = 'Enter a valid amount';
    if (form.minOrderAmount !== '' && rupeesToPaise(form.minOrderAmount) < 0) next.minOrderAmount = 'Enter a valid amount';
    if (form.scope === 'vendor' && form.vendorIds.length === 0) next.vendorIds = 'Select at least one vendor';
    if (form.scope === 'category' && form.categoryIds.length === 0) next.categoryIds = 'Select at least one category';
    if (form.usageLimit !== '') {
      const limit = Number(form.usageLimit);
      if (!Number.isInteger(limit) || limit < 1) next.usageLimit = 'Total uses must be a whole number of 1 or more, or blank for unlimited';
    }
    const perUser = Number(form.perUserLimit);
    if (!Number.isInteger(perUser) || perUser < 1 || perUser > 100) next.perUserLimit = 'Per-customer limit must be between 1 and 100';
    if (!form.expiresAt) next.expiresAt = 'Set an expiry date';
    const startsAtDate = form.startsAt ? new Date(form.startsAt) : new Date();
    const expiresAtDate = form.expiresAt ? new Date(form.expiresAt) : null;
    if (expiresAtDate && !Number.isNaN(expiresAtDate.getTime()) && expiresAtDate <= startsAtDate) next.expiresAt = 'Expiry must be after the start date';
    setErrors(next);
    if (Object.keys(next).length) return;

    const payload = {
      code,
      description: form.description.trim(),
      type: form.type,
      value: form.type === 'percent' ? Number(form.value) : rupeesToPaise(form.value),
      maxDiscount: form.type === 'percent' && form.maxDiscount !== '' ? rupeesToPaise(form.maxDiscount) : null,
      minOrderAmount: form.minOrderAmount === '' ? 0 : rupeesToPaise(form.minOrderAmount),
      scope: form.scope,
      vendorIds: form.scope === 'vendor' ? form.vendorIds : [],
      categoryIds: form.scope === 'category' ? form.categoryIds : [],
      usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
      perUserLimit: perUser,
      startsAt: startsAtDate.toISOString(),
      expiresAt: expiresAtDate.toISOString(),
      isActive: form.isActive,
    };

    setSaving(true);
    try {
      if (isEdit) await api.patch(`/admin/coupons/${coupon.id}`, payload);
      else await api.post('/admin/coupons', payload);
      toast.success(isEdit ? `Coupon ${payload.code} updated.` : `Coupon ${payload.code} created.`, isEdit ? 'Coupon updated' : 'Coupon created');
      await onSaved();
      onClose();
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save that coupon.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={isEdit ? `Edit coupon ${coupon.code}` : 'New coupon'}
      description="Coupons are validated server-side at checkout and applied proportionally across eligible items."
      size="xl"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button size="sm" type="submit" form="coupon-form" loading={saving} data-testid="save-coupon">
            {isEdit ? 'Save changes' : 'Create coupon'}
          </Button>
        </>
      }
    >
      <form id="coupon-form" onSubmit={submit} noValidate className="space-y-4">
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <Field label="Coupon code" htmlFor="coupon-code" required error={errors.code} hint="Customers type this at checkout.">
            <Input id="coupon-code" value={form.code} onChange={(event) => setForm((prev) => ({ ...prev, code: event.target.value.toUpperCase() }))} maxLength={32} placeholder="WELCOME10" className="font-mono uppercase" />
          </Field>
          <Field label="Description" htmlFor="coupon-description" hint="Internal note shown in admin lists.">
            <Input id="coupon-description" value={form.description} onChange={set('description')} maxLength={300} placeholder="Festive offer for home & living" />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Discount type" htmlFor="coupon-type" required>
            <Select id="coupon-type" value={form.type} onChange={set('type')}>
              <option value="percent">Percentage off</option>
              <option value="fixed">Fixed amount off (₹)</option>
            </Select>
          </Field>
          <Field label={form.type === 'percent' ? 'Percent off (1–90)' : 'Amount off (₹)'} htmlFor="coupon-value" required error={errors.value}>
            <Input
              id="coupon-value"
              type="number"
              min="1"
              max={form.type === 'percent' ? 90 : undefined}
              step={form.type === 'percent' ? 1 : 0.01}
              value={form.value}
              onChange={set('value')}
            />
          </Field>
          <Field
            label="Max discount (₹)"
            htmlFor="coupon-max-discount"
            error={errors.maxDiscount}
            hint={form.type === 'percent' ? 'Optional cap on a percentage coupon.' : 'Only applies to percentage coupons.'}
          >
            <Input id="coupon-max-discount" type="number" min="0" step="0.01" value={form.maxDiscount} onChange={set('maxDiscount')} placeholder="No cap" disabled={form.type !== 'percent'} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Minimum order value (₹)" htmlFor="coupon-min-order" error={errors.minOrderAmount} hint="0 = no minimum.">
            <Input id="coupon-min-order" type="number" min="0" step="0.01" value={form.minOrderAmount} onChange={set('minOrderAmount')} placeholder="0" />
          </Field>
          <Field label="Total uses allowed" htmlFor="coupon-usage-limit" error={errors.usageLimit} hint="Blank = unlimited.">
            <Input id="coupon-usage-limit" type="number" min="1" step="1" value={form.usageLimit} onChange={set('usageLimit')} placeholder="Unlimited" />
          </Field>
          <Field label="Uses per customer" htmlFor="coupon-per-user" required error={errors.perUserLimit}>
            <Input id="coupon-per-user" type="number" min="1" max="100" step="1" value={form.perUserLimit} onChange={set('perUserLimit')} />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Starts at" htmlFor="coupon-starts" hint="Defaults to now if left blank.">
            <Input id="coupon-starts" type="datetime-local" value={form.startsAt} onChange={set('startsAt')} />
          </Field>
          <Field label="Expires at" htmlFor="coupon-expires" required error={errors.expiresAt}>
            <Input id="coupon-expires" type="datetime-local" value={form.expiresAt} onChange={set('expiresAt')} />
          </Field>
        </div>

        <Field label="Applies to" htmlFor="coupon-scope" required>
          <Select id="coupon-scope" value={form.scope} onChange={set('scope')}>
            <option value="all">All products on the marketplace</option>
            <option value="category">Products in selected categories</option>
            <option value="vendor">Products from selected vendors</option>
          </Select>
        </Field>

        {form.scope === 'category' && (
          <div>
            <p className="field-label">Eligible categories</p>
            {errors.categoryIds && <p className="mt-1 text-xs font-medium text-red-600">{errors.categoryIds}</p>}
            <div className="mt-2 grid max-h-44 gap-2 overflow-y-auto rounded-2xl border border-line bg-ivory/60 p-3 sm:grid-cols-2">
              {categories.map((category) => (
                <Checkbox key={category.id} label={category.name} checked={form.categoryIds.includes(category.id)} onChange={(event) => toggleId('categoryIds', category.id, event.target.checked)} />
              ))}
            </div>
          </div>
        )}

        {form.scope === 'vendor' && (
          <div>
            <p className="field-label">Eligible vendors</p>
            {errors.vendorIds && <p className="mt-1 text-xs font-medium text-red-600">{errors.vendorIds}</p>}
            <div className="mt-2 grid max-h-44 gap-2 overflow-y-auto rounded-2xl border border-line bg-ivory/60 p-3 sm:grid-cols-2">
              {vendors.length === 0 && <p className="text-xs text-muted">No approved vendors found.</p>}
              {vendors.map((vendor) => (
                <Checkbox key={vendor.id} label={vendor.businessName} checked={form.vendorIds.includes(vendor.id)} onChange={(event) => toggleId('vendorIds', vendor.id, event.target.checked)} />
              ))}
            </div>
          </div>
        )}

        <Checkbox label="Active — customers can apply this coupon at checkout" checked={form.isActive} onChange={set('isActive')} />
      </form>
    </Modal>
  );
}

export default function AdminCouponsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const isActive = searchParams.get('isActive') || '';
  const search = searchParams.get('search') || '';
  const page = Number(searchParams.get('page') || 1);
  const [editing, setEditing] = useState(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['admin-coupons', { isActive, search, page }],
    queryFn: async () =>
      unwrap(
        await api.get('/admin/coupons', {
          params: { page, limit: 10, ...(isActive ? { isActive } : {}), ...(search ? { search } : {}) },
        }),
      ),
    placeholderData: (previous) => previous,
  });

  const { data: vendors = [] } = useQuery({
    queryKey: ['admin-vendors', 'approved-for-coupons'],
    queryFn: async () => unwrap(await api.get('/admin/vendors', { params: { status: 'approved', limit: 100 } })).vendors,
    staleTime: 60 * 1000,
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: async () => unwrap(await api.get('/admin/categories')).categories,
    staleTime: 5 * 60 * 1000,
  });

  const updateParams = (patch) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(patch)) {
      if (value === '' || value === null || value === undefined || (key === 'page' && Number(value) <= 1)) next.delete(key);
      else next.set(key, String(value));
    }
    setSearchParams(next);
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });

  const toggleActive = async (coupon) => {
    try {
      await api.patch(`/admin/coupons/${coupon.id}`, { isActive: !coupon.isActive });
      toast.success(coupon.isActive ? `${coupon.code} is now inactive.` : `${coupon.code} is active again.`);
      await refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not update that coupon.'));
    }
  };

  const remove = async (coupon) => {
    await confirm({
      title: `Delete coupon ${coupon.code}?`,
      description:
        coupon.usedCount > 0
          ? `${coupon.usedCount} redemption(s) exist, so the coupon is deactivated instead of deleted to keep order history accurate.`
          : 'This permanently removes the coupon. It cannot be undone.',
      confirmLabel: 'Delete coupon',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const result = unwrap(await api.delete(`/admin/coupons/${coupon.id}`));
          toast.info(result.deactivated ? `${coupon.code} was deactivated (it has been used before).` : `${coupon.code} deleted.`);
          await refresh();
        } catch (err) {
          toast.error(apiErrorMessage(err, 'We could not delete that coupon.'));
          throw err;
        }
      },
    });
  };

  const coupons = data?.coupons || [];
  const vendorName = (id) => vendors.find((vendor) => vendor.id === String(id))?.businessName;
  const categoryName = (id) => categories.find((category) => category.id === String(id))?.name;
  const scopeLabel = (coupon) => {
    if (coupon.scope === 'vendor') {
      const names = (coupon.vendorIds || []).map((id) => vendorName(id) || 'Vendor');
      return `Vendors: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`;
    }
    if (coupon.scope === 'category') {
      const names = (coupon.categoryIds || []).map((id) => categoryName(id) || 'Category');
      return `Categories: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`;
    }
    return 'All products';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Commerce</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Coupons</h1>
          <p className="mt-1.5 text-sm text-muted">Promotions are re-validated on the server at checkout — scope, limits, expiry and minimum order value are always enforced.</p>
        </div>
        <Button onClick={() => setEditing('new')} data-testid="new-coupon">
          <Plus className="h-4 w-4" /> New coupon
        </Button>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <Tabs items={TABS} value={isActive} onChange={(value) => updateParams({ isActive: value, page: 1 })} />
        <SearchForm
          key={search}
          initial={search}
          placeholder="Search code…"
          ariaLabel="Search coupons"
          onSubmit={(value) => updateParams({ search: value, page: 1 })}
        />
      </div>

      <div className={`transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
        {isLoading ? (
          <PageLoader label="Loading coupons…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : coupons.length === 0 ? (
          <EmptyState
            icon={BadgePercent}
            title="No coupons here yet"
            description="Create a percentage or fixed-amount coupon, scoped to the whole marketplace, a category or specific vendors."
            action={
              <Button onClick={() => setEditing('new')}>
                <Plus className="h-4 w-4" /> New coupon
              </Button>
            }
            className="card"
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead>
                  <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                    <th className="px-5 py-3 font-semibold">Coupon</th>
                    <th className="px-4 py-3 font-semibold">Discount</th>
                    <th className="px-4 py-3 font-semibold">Applies to</th>
                    <th className="px-4 py-3 font-semibold">Usage</th>
                    <th className="px-4 py-3 font-semibold">Validity</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {coupons.map((coupon) => (
                    <tr key={coupon.id} className="align-top transition-colors hover:bg-ivory/40" data-testid="admin-coupon-row">
                      <td className="px-5 py-4">
                        <p className="font-mono text-sm font-bold text-forest-950">{coupon.code}</p>
                        {coupon.description && <p className="mt-0.5 max-w-52 text-xs text-muted">{coupon.description}</p>}
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-forest-950">{couponValueLabel(coupon)}</p>
                        <p className="mt-0.5 text-xs text-muted">{coupon.minOrderAmount > 0 ? `Min order ${inr(coupon.minOrderAmount)}` : 'No minimum order'}</p>
                      </td>
                      <td className="max-w-56 px-4 py-4 text-xs text-ink/75">{scopeLabel(coupon)}</td>
                      <td className="px-4 py-4 text-xs text-ink/75">
                        <p>
                          {coupon.usedCount}
                          {coupon.usageLimit ? ` / ${coupon.usageLimit}` : ''} used
                        </p>
                        <p className="mt-0.5 text-muted">{coupon.perUserLimit} per customer</p>
                      </td>
                      <td className="px-4 py-4 text-xs text-ink/75">
                        <p>From {formatDate(coupon.startsAt)}</p>
                        <p className="mt-0.5 text-muted">Until {formatDate(coupon.expiresAt)}</p>
                      </td>
                      <td className="px-4 py-4">
                        <Badge tone={coupon.isActive ? 'green' : 'neutral'}>{coupon.isActive ? 'Active' : 'Inactive'}</Badge>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button variant="ghost" size="xs" onClick={() => toggleActive(coupon)}>
                            {coupon.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                          <Button variant="secondary" size="xs" onClick={() => setEditing(coupon)}>
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                          <button
                            type="button"
                            onClick={() => remove(coupon)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700"
                            title="Delete coupon"
                            aria-label={`Delete coupon ${coupon.code}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={(next) => updateParams({ page: next })} className="mt-6" />
      </div>

      {editing && (
        <CouponFormModal
          key={editing === 'new' ? 'new' : `${editing.id}:${editing.updatedAt || ''}`}
          coupon={editing === 'new' ? null : editing}
          vendors={vendors}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
