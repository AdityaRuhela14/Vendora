import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { toast } from '../../store/toastStore';
import AddressFields, { EMPTY_ADDRESS, addressPayload, validateAddress } from '../../components/AddressForm';
import { Badge, Button, EmptyState, ErrorState, Modal, Notice, PageLoader, useConfirm } from '../../components/ui';

export default function AddressesPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const confirm = useConfirm();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_ADDRESS);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const { data: addresses = [], isLoading, error, refetch } = useQuery({
    queryKey: ['addresses'],
    queryFn: async () => unwrap(await api.get('/addresses')).addresses,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['addresses'] });

  const openNew = () => {
    setEditing(null);
    setForm({ ...EMPTY_ADDRESS, fullName: user?.name || '', phone: user?.phone || '', isDefault: addresses.length === 0 });
    setErrors({});
    setServerError('');
    setModalOpen(true);
  };

  const openEdit = (address) => {
    setEditing(address);
    setForm({
      label: address.label || 'Home',
      fullName: address.fullName || '',
      phone: address.phone || '',
      line1: address.line1 || '',
      line2: address.line2 || '',
      city: address.city || '',
      state: address.state || '',
      postalCode: address.postalCode || '',
      country: address.country || 'India',
      isDefault: Boolean(address.isDefault),
    });
    setErrors({});
    setServerError('');
    setModalOpen(true);
  };

  const save = async (event) => {
    event.preventDefault();
    setServerError('');
    const nextErrors = validateAddress(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      const payload = addressPayload(form);
      if (editing) await api.patch(`/addresses/${editing.id}`, payload);
      else await api.post('/addresses', payload);
      await invalidate();
      toast.success(editing ? 'Address updated.' : 'Address added.');
      setModalOpen(false);
    } catch (err) {
      setServerError(apiErrorMessage(err, 'We could not save that address.'));
    } finally {
      setSaving(false);
    }
  };

  const makeDefault = async (address) => {
    try {
      await api.patch(`/addresses/${address.id}/default`);
      await invalidate();
      toast.success(`${address.label || 'Address'} is now your default delivery address.`);
    } catch (err) {
      toast.error(apiErrorMessage(err));
    }
  };

  const remove = async (address) => {
    const ok = await confirm({
      title: 'Delete this address?',
      description: `${address.label || 'Address'} — ${address.line1}, ${address.city}. This cannot be undone.`,
      confirmLabel: 'Delete address',
      tone: 'danger',
      onConfirm: async () => {
        try {
          await api.delete(`/addresses/${address.id}`);
          await invalidate();
          toast.info('Address removed.');
        } catch (err) {
          toast.error(apiErrorMessage(err));
          throw err;
        }
      },
    });
    return ok;
  };

  if (isLoading) return <PageLoader label="Loading your addresses…" />;
  if (error) return <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />;

  return (
    <div>
      <div className="card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="label-caps text-clay-600">Delivery</p>
            <h2 className="mt-1 text-3xl text-forest-950">Address book</h2>
            <p className="mt-1.5 text-sm text-muted">Save the places you ship to most — pick one in a click at checkout.</p>
          </div>
          <Button onClick={openNew} data-testid="add-address">
            <Plus className="h-4 w-4" /> Add address
          </Button>
        </div>

        {addresses.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="No saved addresses yet"
            description="Add your home, studio or a gift address so checkout takes seconds."
            action={
              <Button onClick={openNew}>
                <Plus className="h-4 w-4" /> Add your first address
              </Button>
            }
          />
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {addresses.map((address) => (
              <article key={address.id} className={`relative rounded-2xl border p-5 ${address.isDefault ? 'border-forest-900/40 bg-forest-50/50' : 'border-line bg-ivory/50'}`} data-testid="address-card">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-forest-950">{address.fullName}</p>
                  <Badge tone="neutral">{address.label || 'Address'}</Badge>
                  {address.isDefault && (
                    <Badge tone="green">
                      <Star className="h-3 w-3 fill-current" /> Default
                    </Badge>
                  )}
                </div>
                <p className="mt-2 text-sm leading-relaxed text-ink/75">
                  {address.line1}
                  {address.line2 ? `, ${address.line2}` : ''}
                  <br />
                  {address.city}, {address.state} {address.postalCode}
                  <br />
                  {address.country}
                </p>
                <p className="mt-1.5 text-xs text-muted">{address.phone}</p>
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line/70 pt-3">
                  <Button variant="secondary" size="xs" onClick={() => openEdit(address)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  {!address.isDefault && (
                    <Button variant="ghost" size="xs" onClick={() => makeDefault(address)}>
                      <Star className="h-3.5 w-3.5" /> Make default
                    </Button>
                  )}
                  <Button variant="ghost" size="xs" className="text-red-700 hover:bg-red-50 hover:text-red-700" onClick={() => remove(address)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? 'Edit address' : 'Add a new address'}
        description="We use this exactly as entered for delivery and invoices."
        size="lg"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button size="sm" form="address-form" type="submit" loading={saving} data-testid="save-address">
              {editing ? 'Save changes' : 'Add address'}
            </Button>
          </>
        }
      >
        <form id="address-form" onSubmit={save} noValidate>
          {serverError && (
            <Notice tone="error" className="mb-4">
              {serverError}
            </Notice>
          )}
          <AddressFields value={form} onChange={setForm} errors={errors} idPrefix="address-modal" />
        </form>
      </Modal>
    </div>
  );
}
