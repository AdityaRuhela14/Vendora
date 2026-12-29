import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, Plus, Save, Trash2 } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { useCategories } from '../../lib/hooks';
import { inr, paiseToRupees, parseAttributes, rupeesToPaise, statusOf, stringifyAttributes } from '../../lib/format';
import { toast } from '../../store/toastStore';
import {
  Badge,
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Notice,
  PageLoader,
  Select,
  StatusBadge,
  Textarea,
  useConfirm,
} from '../../components/ui';
import ImageUploader from '../../components/ImageUploader';

const MAX_IMAGES = 6;

function newSkuRow() {
  return {
    key: `sku-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    code: '',
    title: '',
    attributes: '',
    price: '',
    compareAtPrice: '',
    stock: '0',
    lowStockThreshold: '5',
    isActive: true,
  };
}

function parseTagInput(text) {
  return [...new Set(String(text).split(',').map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
}

function stripImages(images = []) {
  return images.map((image) => ({ url: image.url, publicId: image.publicId || '', alt: image.alt || '' }));
}

function validateSkuRow(row, label) {
  const errors = {};
  if (!row.title.trim()) errors.title = `${label}: title is required`;
  const price = rupeesToPaise(row.price);
  if (row.price === '' || !Number.isFinite(Number(row.price)) || price < 100) errors.price = `${label}: enter a price of at least ₹1`;
  if (row.compareAtPrice !== '' && row.compareAtPrice !== null) {
    const compare = rupeesToPaise(row.compareAtPrice);
    if (compare < 0) errors.compareAtPrice = `${label}: compare-at price cannot be negative`;
    else if (compare > 0 && compare < price) errors.compareAtPrice = `${label}: compare-at price should be higher than the selling price`;
  }
  const stock = Number(row.stock);
  if (row.stock === '' || !Number.isInteger(stock) || stock < 0) errors.stock = `${label}: stock must be a whole number of 0 or more`;
  const threshold = Number(row.lowStockThreshold === '' ? 5 : row.lowStockThreshold);
  if (!Number.isInteger(threshold) || threshold < 0) errors.lowStockThreshold = `${label}: threshold must be a whole number`;
  if (row.code.trim() && !/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(row.code.trim())) {
    errors.code = `${label}: code must be 3–32 characters (letters, numbers, - or _)`;
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Create form: product fields + SKU rows submitted together
// ---------------------------------------------------------------------------

function CreateProductForm({ categories }) {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', category: '', description: '', brand: '', tags: '', images: [], status: 'draft' });
  const [skus, setSkus] = useState(() => [newSkuRow()]);
  const [errors, setErrors] = useState({ skuErrors: [] });
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const setField = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const setSkuField = (key, field) => (event) => {
    const value = field === 'isActive' ? event.target.checked : event.target.value;
    setSkus((rows) => rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  };

  const validate = () => {
    const next = { skuErrors: [] };
    if (form.name.trim().length < 2) next.name = 'Product name must be at least 2 characters';
    if (!form.category) next.category = 'Choose a category';
    if (form.description.trim().length < 20) next.description = 'Describe the product in at least 20 characters';
    const tags = parseTagInput(form.tags);
    if (tags.length > 15) next.tags = 'Use at most 15 tags';
    if (tags.some((tag) => tag.length > 30)) next.tags = 'Each tag must be 30 characters or fewer';
    if (skus.length === 0) next.skus = 'Add at least one variant';
    if (form.status === 'published' && form.images.length === 0) next.images = 'Add at least one image before publishing';
    next.skuErrors = skus.map((row, index) => validateSkuRow(row, `Variant ${index + 1}`));
    const hasSkuErrors = next.skuErrors.some((entry) => Object.keys(entry).length > 0);
    return { errors: next, hasSkuErrors };
  };

  const submit = async (status) => {
    setServerError('');
    const candidate = { ...form, status };
    setForm(candidate);
    const { errors: nextErrors, hasSkuErrors } = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).some((key) => key !== 'skuErrors' && nextErrors[key]) || hasSkuErrors) {
      setServerError('Please fix the highlighted fields before saving.');
      return;
    }
    const payload = {
      name: candidate.name.trim(),
      category: candidate.category,
      description: candidate.description.trim(),
      brand: candidate.brand.trim(),
      tags: parseTagInput(candidate.tags),
      images: stripImages(candidate.images),
      status,
      skus: skus.map((row) => {
        const sku = {
          title: row.title.trim(),
          attributes: parseAttributes(row.attributes),
          price: rupeesToPaise(row.price),
          compareAtPrice: row.compareAtPrice === '' ? 0 : rupeesToPaise(row.compareAtPrice),
          stock: Number(row.stock || 0),
          lowStockThreshold: Number(row.lowStockThreshold === '' ? 5 : row.lowStockThreshold),
          isActive: row.isActive,
        };
        if (row.code.trim()) sku.code = row.code.trim().toUpperCase();
        return sku;
      }),
    };
    setSaving(true);
    try {
      const { product } = unwrap(await api.post('/vendor/products', payload));
      toast.success(
        status === 'published'
          ? 'Product saved and submitted for moderation. It goes live once approved.'
          : 'Draft saved. Publish it whenever you’re ready.',
        status === 'published' ? 'Submitted for review' : 'Draft saved',
      );
      navigate(`/vendor/products/${product.id}`);
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save this product.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {serverError && <Notice tone="error">{serverError}</Notice>}

      <datalist id="vendora-category-options">
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </datalist>

      <div className="grid gap-6 xl:grid-cols-[1fr_330px]">
        <div className="space-y-6">
          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Product details</h2>
            <p className="mt-1 text-xs text-muted">Customers see this information on the product page.</p>
            <div className="mt-5 space-y-4">
              <Field label="Product name" htmlFor="product-name" required error={errors.name}>
                <Input id="product-name" value={form.name} onChange={setField('name')} maxLength={160} placeholder="e.g. Hand-thrown Stoneware Mug" />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Category" htmlFor="product-category" required error={errors.category} hint="Only active marketplace categories can be used.">
                  <Select id="product-category" value={form.category} onChange={setField('category')}>
                    <option value="">Select a category…</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Brand / maker label" htmlFor="product-brand" hint="Optional — e.g. your studio name.">
                  <Input id="product-brand" value={form.brand} onChange={setField('brand')} maxLength={80} placeholder="Aranya Studio" />
                </Field>
              </div>
              <Field
                label="Description"
                htmlFor="product-description"
                required
                error={errors.description}
                hint={`${form.description.trim().length}/5000 characters · at least 20. Mention materials, dimensions, care and what makes it special.`}
              >
                <Textarea id="product-description" rows={7} value={form.description} onChange={setField('description')} maxLength={5000} />
              </Field>
              <Field label="Tags" htmlFor="product-tags" error={errors.tags} hint="Comma-separated, up to 15. Tags help shoppers discover your product.">
                <Input id="product-tags" value={form.tags} onChange={setField('tags')} placeholder="ceramic, handmade, mug, kitchen" />
              </Field>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl text-forest-950">Images</h2>
                <p className="mt-1 text-xs text-muted">Up to {MAX_IMAGES} images. The first image is the cover shown in listings.</p>
              </div>
            </div>
            {errors.images && <p className="mt-3 text-xs font-medium text-red-600">{errors.images}</p>}
            <div className="mt-4">
              <ImageUploader images={form.images} onChange={(images) => setForm((prev) => ({ ...prev, images }))} folder="products" max={MAX_IMAGES} />
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl text-forest-950">Variants & stock</h2>
                <p className="mt-1 text-xs text-muted">Every product needs at least one variant (SKU) with its own price and stock.</p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setSkus((rows) => [...rows, newSkuRow()])} data-testid="add-sku-row">
                <Plus className="h-3.5 w-3.5" /> Add variant
              </Button>
            </div>
            {errors.skus && <p className="mt-3 text-xs font-medium text-red-600">{errors.skus}</p>}
            <div className="mt-4 space-y-4">
              {skus.map((row, index) => {
                const rowErrors = errors.skuErrors?.[index] || {};
                return (
                  <div key={row.key} className="rounded-2xl border border-line bg-ivory/50 p-4" data-testid="sku-row">
                    <div className="flex items-center justify-between gap-2">
                      <p className="label-caps text-forest-800">Variant {index + 1}</p>
                      {skus.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSkus((rows) => rows.filter((item) => item.key !== row.key))}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline-offset-2 hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      )}
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <Field label="Variant title" htmlFor={`sku-title-${row.key}`} required error={rowErrors.title} className="sm:col-span-2">
                        <Input
                          id={`sku-title-${row.key}`}
                          value={row.title}
                          onChange={setSkuField(row.key, 'title')}
                          maxLength={120}
                          placeholder="e.g. Indigo / 300 ml"
                        />
                      </Field>
                      <Field label="Attributes" htmlFor={`sku-attr-${row.key}`} hint="Optional. Comma-separated Key: Value pairs, e.g. Colour: Indigo, Size: M" className="sm:col-span-2">
                        <Input id={`sku-attr-${row.key}`} value={row.attributes} onChange={setSkuField(row.key, 'attributes')} placeholder="Colour: Indigo, Size: M" />
                      </Field>
                      <Field label="Selling price (₹)" htmlFor={`sku-price-${row.key}`} required error={rowErrors.price}>
                        <Input id={`sku-price-${row.key}`} type="number" min="1" step="0.01" inputMode="decimal" value={row.price} onChange={setSkuField(row.key, 'price')} placeholder="1299" />
                      </Field>
                      <Field label="Compare-at price (₹)" htmlFor={`sku-compare-${row.key}`} error={rowErrors.compareAtPrice} hint="Optional strike-through price. Leave blank if not on sale.">
                        <Input id={`sku-compare-${row.key}`} type="number" min="0" step="0.01" inputMode="decimal" value={row.compareAtPrice} onChange={setSkuField(row.key, 'compareAtPrice')} placeholder="1599" />
                      </Field>
                      <Field label="Stock on hand" htmlFor={`sku-stock-${row.key}`} required error={rowErrors.stock}>
                        <Input id={`sku-stock-${row.key}`} type="number" min="0" step="1" inputMode="numeric" value={row.stock} onChange={setSkuField(row.key, 'stock')} />
                      </Field>
                      <Field label="Low-stock alert at" htmlFor={`sku-threshold-${row.key}`} error={rowErrors.lowStockThreshold} hint="We flag this variant when available stock drops to this number.">
                        <Input id={`sku-threshold-${row.key}`} type="number" min="0" step="1" inputMode="numeric" value={row.lowStockThreshold} onChange={setSkuField(row.key, 'lowStockThreshold')} />
                      </Field>
                      <Field label="SKU code" htmlFor={`sku-code-${row.key}`} error={rowErrors.code} hint="Optional. Leave blank to auto-generate. 3–32 letters, numbers, - or _." className="sm:col-span-2">
                        <Input id={`sku-code-${row.key}`} value={row.code} onChange={setSkuField(row.key, 'code')} placeholder="Auto-generated" className="font-mono uppercase" />
                      </Field>
                      <div className="sm:col-span-2">
                        <Checkbox label="Active — available for customers to buy" checked={row.isActive} onChange={setSkuField(row.key, 'isActive')} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <section className="card p-5">
            <h2 className="text-2xl text-forest-950">Publishing</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              New products are reviewed by our moderation team before they appear publicly. You can keep working on a draft at any time.
            </p>
            <div className="mt-4 space-y-2">
              <Button className="w-full" loading={saving} onClick={() => submit('draft')} variant="secondary" data-testid="save-draft">
                <Save className="h-4 w-4" /> Save as draft
              </Button>
              <Button className="w-full" loading={saving} onClick={() => submit('published')} data-testid="save-publish">
                Submit for review
              </Button>
            </div>
            <ul className="mt-4 space-y-2 rounded-2xl bg-ivory/70 px-4 py-3 text-xs leading-relaxed text-muted">
              <li>• At least one image is required to publish.</li>
              <li>• Prices are stored in rupees and settled in paise.</li>
              <li>• Stock is reserved atomically at checkout, so you never oversell.</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Edit mode: variant manager
// ---------------------------------------------------------------------------

function SkuEditorRow({ productId, sku, onChanged }) {
  const confirm = useConfirm();
  const [draft, setDraft] = useState(() => ({
    code: sku.code,
    title: sku.title,
    attributes: stringifyAttributes(sku.attributes || {}),
    price: paiseToRupees(sku.price),
    compareAtPrice: sku.compareAtPrice ? paiseToRupees(sku.compareAtPrice) : '',
    stock: String(sku.stock),
    lowStockThreshold: String(sku.lowStockThreshold ?? 5),
    isActive: sku.isActive,
  }));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const set = (field) => (event) => setDraft((prev) => ({ ...prev, [field]: field === 'isActive' ? event.target.checked : event.target.value }));

  const dirty = useMemo(() => {
    const original = {
      code: sku.code,
      title: sku.title,
      attributes: stringifyAttributes(sku.attributes || {}),
      price: paiseToRupees(sku.price),
      compareAtPrice: sku.compareAtPrice ? paiseToRupees(sku.compareAtPrice) : '',
      stock: String(sku.stock),
      lowStockThreshold: String(sku.lowStockThreshold ?? 5),
      isActive: sku.isActive,
    };
    return Object.keys(original).some((key) => String(original[key]) !== String(draft[key]));
  }, [draft, sku]);

  const save = async () => {
    const rowErrors = validateSkuRow(draft, 'Variant');
    if (draft.code.trim() && !/^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/.test(draft.code.trim())) {
      rowErrors.code = 'Code must be 3–32 characters (letters, numbers, - or _)';
    }
    setErrors(rowErrors);
    if (Object.keys(rowErrors).length) return;
    const payload = {};
    if (draft.title.trim() !== sku.title) payload.title = draft.title.trim();
    if (draft.code.trim().toUpperCase() !== sku.code) payload.code = draft.code.trim().toUpperCase();
    if (JSON.stringify(parseAttributes(draft.attributes)) !== JSON.stringify(sku.attributes || {})) payload.attributes = parseAttributes(draft.attributes);
    const price = rupeesToPaise(draft.price);
    if (price !== sku.price) payload.price = price;
    const compare = draft.compareAtPrice === '' ? 0 : rupeesToPaise(draft.compareAtPrice);
    if (compare !== (sku.compareAtPrice || 0)) payload.compareAtPrice = compare;
    const stock = Number(draft.stock);
    if (stock !== sku.stock) payload.stock = stock;
    const threshold = Number(draft.lowStockThreshold === '' ? 5 : draft.lowStockThreshold);
    if (threshold !== (sku.lowStockThreshold ?? 5)) payload.lowStockThreshold = threshold;
    if (draft.isActive !== sku.isActive) payload.isActive = draft.isActive;
    if (Object.keys(payload).length === 0) {
      toast.info('No changes to save for this variant.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/vendor/products/${productId}/skus/${sku.id}`, payload);
      toast.success(`Variant “${draft.title.trim()}” updated.`);
      await onChanged();
    } catch (error) {
      setErrors({ form: apiErrorMessage(error, 'We could not update this variant.') });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    await confirm({
      title: `Remove variant “${sku.title}”?`,
      description:
        'Variants that were never ordered are deleted. Variants with order history are deactivated so past orders remain accurate. Reserved stock must be released first.',
      confirmLabel: 'Remove variant',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const result = unwrap(await api.delete(`/vendor/products/${productId}/skus/${sku.id}`));
          toast.info(result.deactivated ? 'Variant deactivated (it appears in past orders).' : 'Variant deleted.');
          await onChanged();
        } catch (error) {
          toast.error(apiErrorMessage(error, 'We could not remove that variant.'));
          throw error;
        }
      },
    });
  };

  return (
    <div className="rounded-2xl border border-line bg-ivory/50 p-4" data-testid="sku-edit-row">
      {errors.form && <Notice tone="error" className="mb-3">{errors.form}</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-forest-900">{sku.code}</span>
          {sku.reserved > 0 && <Badge tone="amber">{sku.reserved} reserved</Badge>}
          <Badge tone={sku.available <= 0 ? 'red' : sku.isLowStock ? 'clay' : 'green'}>{sku.available} available</Badge>
          {!sku.isActive && <Badge tone="neutral">Inactive</Badge>}
        </div>
        <button type="button" onClick={remove} className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 underline-offset-2 hover:underline">
          <Trash2 className="h-3.5 w-3.5" /> Remove
        </button>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Variant title" htmlFor={`edit-title-${sku.id}`} error={errors.title} className="sm:col-span-2">
          <Input id={`edit-title-${sku.id}`} value={draft.title} onChange={set('title')} maxLength={120} />
        </Field>
        <Field label="SKU code" htmlFor={`edit-code-${sku.id}`} error={errors.code}>
          <Input id={`edit-code-${sku.id}`} value={draft.code} onChange={set('code')} className="font-mono uppercase" />
        </Field>
        <Field label="Attributes" htmlFor={`edit-attr-${sku.id}`} hint="Key: Value, …">
          <Input id={`edit-attr-${sku.id}`} value={draft.attributes} onChange={set('attributes')} />
        </Field>
        <Field label="Price (₹)" htmlFor={`edit-price-${sku.id}`} error={errors.price}>
          <Input id={`edit-price-${sku.id}`} type="number" min="1" step="0.01" value={draft.price} onChange={set('price')} />
        </Field>
        <Field label="Compare-at (₹)" htmlFor={`edit-compare-${sku.id}`} error={errors.compareAtPrice}>
          <Input id={`edit-compare-${sku.id}`} type="number" min="0" step="0.01" value={draft.compareAtPrice} onChange={set('compareAtPrice')} placeholder="None" />
        </Field>
        <Field label="Stock on hand" htmlFor={`edit-stock-${sku.id}`} error={errors.stock} hint={sku.reserved > 0 ? `${sku.reserved} reserved in pending checkouts` : undefined}>
          <Input id={`edit-stock-${sku.id}`} type="number" min={sku.reserved} step="1" value={draft.stock} onChange={set('stock')} />
        </Field>
        <Field label="Low-stock alert at" htmlFor={`edit-threshold-${sku.id}`} error={errors.lowStockThreshold}>
          <Input id={`edit-threshold-${sku.id}`} type="number" min="0" step="1" value={draft.lowStockThreshold} onChange={set('lowStockThreshold')} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3">
        <Checkbox label="Active for sale" checked={draft.isActive} onChange={set('isActive')} />
        <Button size="sm" onClick={save} loading={saving} disabled={!dirty} data-testid="save-sku">
          <Save className="h-3.5 w-3.5" /> Save variant
        </Button>
      </div>
    </div>
  );
}

function AddSkuForm({ productId, onChanged, onClose }) {
  const [row, setRow] = useState(() => newSkuRow());
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field) => (event) => setRow((prev) => ({ ...prev, [field]: field === 'isActive' ? event.target.checked : event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setServerError('');
    const rowErrors = validateSkuRow(row, 'Variant');
    setErrors(rowErrors);
    if (Object.keys(rowErrors).length) return;
    const payload = {
      title: row.title.trim(),
      attributes: parseAttributes(row.attributes),
      price: rupeesToPaise(row.price),
      compareAtPrice: row.compareAtPrice === '' ? 0 : rupeesToPaise(row.compareAtPrice),
      stock: Number(row.stock || 0),
      lowStockThreshold: Number(row.lowStockThreshold === '' ? 5 : row.lowStockThreshold),
      isActive: row.isActive,
    };
    if (row.code.trim()) payload.code = row.code.trim().toUpperCase();
    setSaving(true);
    try {
      unwrap(await api.post(`/vendor/products/${productId}/skus`, payload));
      toast.success('Variant added.');
      await onChanged();
      onClose();
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not add that variant.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="rounded-2xl border border-forest-200 bg-forest-50/50 p-4" data-testid="add-sku-form">
      <p className="label-caps text-forest-800">New variant</p>
      {serverError && <Notice tone="error" className="mt-3">{serverError}</Notice>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Variant title" htmlFor="add-sku-title" required error={errors.title} className="sm:col-span-2">
          <Input id="add-sku-title" value={row.title} onChange={set('title')} maxLength={120} placeholder="e.g. Sand / 400 ml" />
        </Field>
        <Field label="Attributes" htmlFor="add-sku-attr" hint="Key: Value, …">
          <Input id="add-sku-attr" value={row.attributes} onChange={set('attributes')} placeholder="Colour: Sand" />
        </Field>
        <Field label="SKU code" htmlFor="add-sku-code" error={errors.code} hint="Blank = auto">
          <Input id="add-sku-code" value={row.code} onChange={set('code')} className="font-mono uppercase" />
        </Field>
        <Field label="Price (₹)" htmlFor="add-sku-price" required error={errors.price}>
          <Input id="add-sku-price" type="number" min="1" step="0.01" value={row.price} onChange={set('price')} />
        </Field>
        <Field label="Compare-at (₹)" htmlFor="add-sku-compare" error={errors.compareAtPrice}>
          <Input id="add-sku-compare" type="number" min="0" step="0.01" value={row.compareAtPrice} onChange={set('compareAtPrice')} placeholder="None" />
        </Field>
        <Field label="Stock on hand" htmlFor="add-sku-stock" required error={errors.stock}>
          <Input id="add-sku-stock" type="number" min="0" step="1" value={row.stock} onChange={set('stock')} />
        </Field>
        <Field label="Low-stock alert at" htmlFor="add-sku-threshold" error={errors.lowStockThreshold}>
          <Input id="add-sku-threshold" type="number" min="0" step="1" value={row.lowStockThreshold} onChange={set('lowStockThreshold')} />
        </Field>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <Checkbox label="Active for sale" checked={row.isActive} onChange={set('isActive')} />
        <div className="flex gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" size="sm" loading={saving} data-testid="submit-new-sku">
            <Plus className="h-3.5 w-3.5" /> Add variant
          </Button>
        </div>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Edit mode: product editor (initialised once per loaded product)
// ---------------------------------------------------------------------------

function EditProductForm({ product, categories }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  const initial = useMemo(
    () => ({
      name: product.name,
      category: product.category?.id || '',
      description: product.description,
      brand: product.brand || '',
      tags: (product.tags || []).join(', '),
      images: stripImages(product.images || []),
      status: product.status,
    }),
    [product],
  );

  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);
  const [addingSku, setAddingSku] = useState(false);

  const setField = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  const refreshProduct = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor-product', product.id] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-products'] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-inventory'] }),
    ]);
  };

  const buildDiff = () => {
    const diff = {};
    if (form.name.trim() !== initial.name) diff.name = form.name.trim();
    if (form.category !== initial.category) diff.category = form.category;
    if (form.description.trim() !== initial.description) diff.description = form.description.trim();
    if (form.brand.trim() !== initial.brand) diff.brand = form.brand.trim();
    const tags = parseTagInput(form.tags);
    if (JSON.stringify(tags) !== JSON.stringify(parseTagInput(initial.tags))) diff.tags = tags;
    if (JSON.stringify(stripImages(form.images)) !== JSON.stringify(stripImages(initial.images))) diff.images = stripImages(form.images);
    if (form.status !== initial.status) diff.status = form.status;
    return diff;
  };

  const save = async () => {
    setServerError('');
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Product name must be at least 2 characters';
    if (!form.category) next.category = 'Choose a category';
    if (form.description.trim().length < 20) next.description = 'Describe the product in at least 20 characters';
    const tags = parseTagInput(form.tags);
    if (tags.length > 15) next.tags = 'Use at most 15 tags';
    if (tags.some((tag) => tag.length > 30)) next.tags = 'Each tag must be 30 characters or fewer';
    if (form.images.length === 0 && (form.status || product.status) === 'published') next.images = 'A published product needs at least one image';
    setErrors(next);
    if (Object.keys(next).length) {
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
      const { product: updated } = unwrap(await api.patch(`/vendor/products/${product.id}`, diff));
      toast.success(
        updated.status === 'archived' ? 'Product archived and hidden from the storefront.' : diff.status === 'published' ? 'Product published.' : 'Product updated.',
      );
      if (['flagged', 'removed'].includes(product.moderationStatus) && ['name', 'description', 'brand', 'tags', 'images', 'category'].some((key) => diff[key] !== undefined)) {
        toast.info('Because you changed listing content, the product goes back to moderation review.', 'Back in review');
      }
      await refreshProduct();
      await queryClient.invalidateQueries({ queryKey: ['vendor-analytics'] });
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save your changes.'));
    } finally {
      setSaving(false);
    }
  };

  const deleteProduct = async () => {
    await confirm({
      title: `Delete “${product.name}”?`,
      description: 'Products with order history or reserved stock are archived instead of deleted so past orders stay intact.',
      confirmLabel: 'Delete product',
      tone: 'danger',
      onConfirm: async () => {
        try {
          const result = unwrap(await api.delete(`/vendor/products/${product.id}`));
          toast.info(result.archived ? 'Product archived (it has order history).' : 'Product deleted.');
          await queryClient.invalidateQueries({ queryKey: ['vendor-products'] });
          navigate('/vendor/products');
        } catch (error) {
          toast.error(apiErrorMessage(error, 'We could not delete that product.'));
          throw error;
        }
      },
    });
  };

  const dirty = Object.keys(buildDiff()).length > 0;
  const moderation = statusOf('moderation', product.moderationStatus);
  const publiclyVisible = product.status === 'published' && product.moderationStatus === 'approved';

  return (
    <div className="space-y-6">
      {serverError && <Notice tone="error">{serverError}</Notice>}
      {product.moderationStatus === 'pending' && (
        <Notice tone="warn" title="Waiting for moderation">
          This listing is in the review queue. It becomes visible to customers once published and approved.
        </Notice>
      )}
      {['flagged', 'removed'].includes(product.moderationStatus) && (
        <Notice tone="error" title={`Product ${product.moderationStatus} by moderation`}>
          {product.moderationNote || 'Please review the listing guidelines.'} Editing listing content (name, description, images, category, brand or tags) sends it back for review.
        </Notice>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_330px]">
        <div className="space-y-6">
          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Product details</h2>
            <div className="mt-5 space-y-4">
              <Field label="Product name" htmlFor="product-name" required error={errors.name}>
                <Input id="product-name" value={form.name} onChange={setField('name')} maxLength={160} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Category" htmlFor="product-category" required error={errors.category}>
                  <Select id="product-category" value={form.category} onChange={setField('category')}>
                    <option value="">Select a category…</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                    {product.category && !categories.some((category) => category.id === product.category.id) && (
                      <option value={product.category.id}>{product.category.name} (inactive)</option>
                    )}
                  </Select>
                </Field>
                <Field label="Brand / maker label" htmlFor="product-brand">
                  <Input id="product-brand" value={form.brand} onChange={setField('brand')} maxLength={80} />
                </Field>
              </div>
              <Field label="Description" htmlFor="product-description" required error={errors.description} hint={`${form.description.trim().length}/5000 characters · at least 20`}>
                <Textarea id="product-description" rows={7} value={form.description} onChange={setField('description')} maxLength={5000} />
              </Field>
              <Field label="Tags" htmlFor="product-tags" error={errors.tags} hint="Comma-separated, up to 15.">
                <Input id="product-tags" value={form.tags} onChange={setField('tags')} />
              </Field>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="text-2xl text-forest-950">Images</h2>
            <p className="mt-1 text-xs text-muted">Up to {MAX_IMAGES} images. The first image is the cover.</p>
            {errors.images && <p className="mt-3 text-xs font-medium text-red-600">{errors.images}</p>}
            <div className="mt-4">
              <ImageUploader images={form.images} onChange={(images) => setForm((prev) => ({ ...prev, images }))} folder="products" max={MAX_IMAGES} />
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl text-forest-950">Variants & stock</h2>
                <p className="mt-1 text-xs text-muted">Changes to each variant are saved individually — stock reserved in pending checkouts is always protected.</p>
              </div>
              {!addingSku && (
                <Button variant="secondary" size="sm" onClick={() => setAddingSku(true)} data-testid="open-add-sku">
                  <Plus className="h-3.5 w-3.5" /> Add variant
                </Button>
              )}
            </div>
            <div className="mt-4 space-y-4">
              {addingSku && <AddSkuForm productId={product.id} onChanged={refreshProduct} onClose={() => setAddingSku(false)} />}
              {product.skus?.length ? (
                product.skus.map((sku) => <SkuEditorRow key={`${sku.id}:${sku.updatedAt}`} productId={product.id} sku={sku} onChanged={refreshProduct} />)
              ) : (
                <EmptyState icon={Plus} title="No variants yet" description="Add a variant so customers can buy this product." />
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <section className="card p-5">
            <h2 className="text-2xl text-forest-950">Publishing</h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <StatusBadge meta={statusOf('product', form.status)} />
              <StatusBadge meta={moderation} />
            </div>
            {form.status === 'published' && product.moderationStatus === 'pending' && (
              <p className="mt-2 text-xs leading-relaxed text-muted">Published once approved — the storefront link appears after moderation.</p>
            )}
            <div className="mt-4">
              <Field label="Visibility" htmlFor="product-status" hint="Published + approved products appear on the marketplace.">
                <Select id="product-status" value={form.status} onChange={setField('status')}>
                  <option value="draft">Draft — hidden</option>
                  <option value="published">Published — visible once approved</option>
                  <option value="archived">Archived — retired from sale</option>
                </Select>
              </Field>
            </div>
            <div className="mt-4 space-y-2">
              <Button className="w-full" loading={saving} onClick={save} disabled={!dirty} data-testid="save-product">
                <Save className="h-4 w-4" /> Save changes
              </Button>
              {publiclyVisible && (
                <Button as={Link} to={`/products/${product.slug}`} variant="secondary" className="w-full">
                  <ExternalLink className="h-4 w-4" /> View on storefront
                </Button>
              )}
            </div>
            {dirty && <p className="mt-3 text-center text-[11px] font-medium text-clay-700">You have unsaved changes.</p>}
          </section>

          <section className="card p-5">
            <h2 className="text-lg text-forest-950">At a glance</h2>
            <dl className="mt-3 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted">Price range</dt>
                <dd className="font-medium text-forest-950">
                  {product.minPrice === product.maxPrice ? inr(product.minPrice) : `${inr(product.minPrice)} – ${inr(product.maxPrice)}`}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Available stock</dt>
                <dd className="font-medium text-forest-950">{product.totalStock}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Units sold</dt>
                <dd className="font-medium text-forest-950">{product.soldCount}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Rating</dt>
                <dd className="font-medium text-forest-950">
                  {product.ratingCount ? `${Number(product.ratingAverage).toFixed(1)} ★ (${product.ratingCount})` : 'No reviews yet'}
                </dd>
              </div>
            </dl>
            <Button variant="ghost" size="sm" className="mt-4 w-full text-red-700 hover:bg-red-50 hover:text-red-700" onClick={deleteProduct} data-testid="delete-product">
              <Trash2 className="h-3.5 w-3.5" /> Delete product
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Route page: new vs edit
// ---------------------------------------------------------------------------

export default function VendorProductFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const { data: categories = [], isLoading: loadingCategories, error: categoriesError, refetch: refetchCategories } = useCategories();

  const { data: product, isLoading, error, refetch } = useQuery({
    queryKey: ['vendor-product', id],
    queryFn: async () => unwrap(await api.get(`/vendor/products/${id}`)).product,
    enabled: isEdit,
  });

  return (
    <div className="space-y-6">
      <div>
        <Link to="/vendor/products" className="inline-flex items-center gap-1.5 text-sm font-semibold text-forest-800 underline-offset-2 hover:underline">
          <ArrowLeft className="h-4 w-4" /> All products
        </Link>
        <p className="label-caps mt-4 text-clay-600">Catalogue</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">{isEdit ? 'Edit product' : 'New product'}</h1>
        <p className="mt-1.5 text-sm text-muted">
          {isEdit ? 'Update the listing, publishing status and variants.' : 'Add photos, describe your craft and set up variants with price and stock.'}
        </p>
      </div>

      {loadingCategories ? (
        <PageLoader label="Loading categories…" />
      ) : categoriesError ? (
        <ErrorState error={apiErrorMessage(categoriesError)} onRetry={refetchCategories} />
      ) : isEdit ? (
        isLoading ? (
          <PageLoader label="Loading product…" />
        ) : error || !product ? (
          <ErrorState error={apiErrorMessage(error, 'We couldn’t find that product in your store.')} onRetry={refetch} />
        ) : (
          <EditProductForm key={product.id} product={product} categories={categories} />
        )
      ) : (
        <CreateProductForm categories={categories} />
      )}
    </div>
  );
}
