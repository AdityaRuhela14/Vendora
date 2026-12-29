import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderTree, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { toast } from '../../store/toastStore';
import { Badge, Button, Checkbox, EmptyState, ErrorState, Field, Input, Modal, Notice, PageLoader, SafeImage, Select, Textarea, useConfirm } from '../../components/ui';

const EMPTY_CATEGORY = { name: '', description: '', imageUrl: '', parent: '', isActive: true, sortOrder: '0' };

function CategoryFormModal({ category, categories, onClose, onSaved }) {
  const isEdit = Boolean(category);
  const [form, setForm] = useState(() =>
    isEdit
      ? {
          name: category.name || '',
          description: category.description || '',
          imageUrl: category.imageUrl || '',
          parent: category.parent ? String(category.parent) : '',
          isActive: Boolean(category.isActive),
          sortOrder: String(category.sortOrder ?? 0),
        }
      : EMPTY_CATEGORY,
  );
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field) => (event) => setForm((prev) => ({ ...prev, [field]: field === 'isActive' ? event.target.checked : event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setServerError('');
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Name must be at least 2 characters';
    const sortOrder = Number(form.sortOrder || 0);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 9999) next.sortOrder = 'Sort order must be a whole number between 0 and 9999';
    if (form.imageUrl.trim() && !/^https?:\/\/|^\//i.test(form.imageUrl.trim())) next.imageUrl = 'Use a full URL (https://…) or an uploaded image path (/uploads/…)';
    setErrors(next);
    if (Object.keys(next).length) return;
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      imageUrl: form.imageUrl.trim(),
      parent: form.parent || null,
      isActive: form.isActive,
      sortOrder,
    };
    setSaving(true);
    try {
      if (isEdit) await api.patch(`/admin/categories/${category.id}`, payload);
      else await api.post('/admin/categories', payload);
      toast.success(isEdit ? 'Category updated.' : 'Category created.');
      await onSaved();
      onClose();
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save that category.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={isEdit ? `Edit ${category.name}` : 'New category'}
      description="Categories organise the marketplace navigation and let vendors pick where their products belong."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button size="sm" type="submit" form="category-form" loading={saving} data-testid="save-category">
            {isEdit ? 'Save changes' : 'Create category'}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={submit} noValidate className="space-y-4">
        {serverError && <Notice tone="error">{serverError}</Notice>}
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="Name" htmlFor="cat-name" required error={errors.name}>
            <Input id="cat-name" value={form.name} onChange={set('name')} maxLength={80} placeholder="e.g. Home & Living" />
          </Field>
          <Field label="Sort order" htmlFor="cat-sort" error={errors.sortOrder} hint="Low numbers appear first.">
            <Input id="cat-sort" type="number" min="0" max="9999" step="1" value={form.sortOrder} onChange={set('sortOrder')} />
          </Field>
        </div>
        <Field label="Description" htmlFor="cat-description" hint="Optional. Shown on category landing areas.">
          <Textarea id="cat-description" rows={3} value={form.description} onChange={set('description')} maxLength={1000} />
        </Field>
        <Field label="Image URL" htmlFor="cat-image" error={errors.imageUrl} hint="Optional. https://… or a path under /uploads/.">
          <Input id="cat-image" value={form.imageUrl} onChange={set('imageUrl')} maxLength={500} placeholder="https://…" />
        </Field>
        {form.imageUrl.trim() && (
          <div className="h-28 w-48 overflow-hidden rounded-2xl border border-line bg-sand">
            <SafeImage src={form.imageUrl.trim()} alt="Category preview" className="h-full w-full object-cover" />
          </div>
        )}
        <Field label="Parent category" htmlFor="cat-parent" hint="Leave as “None” for a top-level category.">
          <Select id="cat-parent" value={form.parent} onChange={set('parent')}>
            <option value="">None — top-level category</option>
            {categories
              .filter((item) => item.id !== category?.id)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </Select>
        </Field>
        <Checkbox label="Active — visible in the marketplace and selectable by vendors" checked={form.isActive} onChange={set('isActive')} />
      </form>
    </Modal>
  );
}

export default function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null); // null | 'new' | category

  const { data: categories = [], isLoading, error, refetch } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: async () => unwrap(await api.get('/admin/categories')).categories,
  });

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-categories'] }),
      queryClient.invalidateQueries({ queryKey: ['categories'] }),
    ]);
  };

  const remove = async (category) => {
    await confirm({
      title: `Delete “${category.name}”?`,
      description:
        category.productCount > 0
          ? `${category.productCount} product(s) use this category, so it can’t be deleted. Deactivate it instead to hide it from new listings.`
          : 'This permanently removes the category. Categories with products or child categories cannot be deleted.',
      confirmLabel: 'Delete category',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.delete(`/admin/categories/${category.id}`);
          toast.info('Category deleted.');
          await refresh();
        } catch (err) {
          toast.error(apiErrorMessage(err, 'We could not delete that category.'));
          throw err;
        }
      },
    });
  };

  const toggleActive = async (category) => {
    try {
      await api.patch(`/admin/categories/${category.id}`, { isActive: !category.isActive });
      toast.success(category.isActive ? `${category.name} is now hidden from the marketplace.` : `${category.name} is active again.`);
      await refresh();
    } catch (err) {
      toast.error(apiErrorMessage(err, 'We could not update that category.'));
    }
  };

  const nameById = new Map(categories.map((category) => [String(category.id), category.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-clay-600">Catalogue</p>
          <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Categories</h1>
          <p className="mt-1.5 text-sm text-muted">Curate how the marketplace is organised. Inactive categories stay attached to existing products but can’t be chosen for new ones.</p>
        </div>
        <Button onClick={() => setEditing('new')} data-testid="new-category">
          <Plus className="h-4 w-4" /> New category
        </Button>
      </div>

      {isLoading ? (
        <PageLoader label="Loading categories…" />
      ) : error ? (
        <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
      ) : categories.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No categories yet"
          description="Create your first category so vendors can list products and shoppers can browse."
          action={
            <Button onClick={() => setEditing('new')}>
              <Plus className="h-4 w-4" /> New category
            </Button>
          }
          className="card"
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                  <th className="px-5 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Parent</th>
                  <th className="px-4 py-3 text-right font-semibold">Products</th>
                  <th className="px-4 py-3 text-right font-semibold">Sort</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {categories.map((category) => (
                  <tr key={category.id} className="align-middle transition-colors hover:bg-ivory/40" data-testid="admin-category-row">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-sand">
                          <SafeImage src={category.imageUrl} alt="" className="h-full w-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-forest-950">{category.name}</p>
                          <p className="text-xs text-muted">
                            <span className="font-mono">/{category.slug}</span>
                            {category.description ? ` · ${category.description}` : ''}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-ink/75">{category.parent ? nameById.get(String(category.parent)) || '—' : '—'}</td>
                    <td className="px-4 py-3.5 text-right text-ink/75">{category.productCount}</td>
                    <td className="px-4 py-3.5 text-right text-ink/75">{category.sortOrder}</td>
                    <td className="px-4 py-3.5">
                      <Badge tone={category.isActive ? 'green' : 'neutral'}>{category.isActive ? 'Active' : 'Hidden'}</Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="ghost" size="xs" onClick={() => toggleActive(category)}>
                          {category.isActive ? 'Hide' : 'Activate'}
                        </Button>
                        <Button variant="secondary" size="xs" onClick={() => setEditing(category)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </Button>
                        <button
                          type="button"
                          onClick={() => remove(category)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700"
                          title="Delete category"
                          aria-label={`Delete ${category.name}`}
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

      {editing && (
        <CategoryFormModal
          key={editing === 'new' ? 'new' : editing.id}
          category={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}
