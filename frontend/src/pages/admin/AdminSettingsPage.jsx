import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AlertTriangle, RefreshCcw, Save, Settings2, Truck, Wrench } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../../lib/api';
import { formatDateTime, paiseToRupees, rupeesToPaise } from '../../lib/format';
import { toast } from '../../store/toastStore';
import { Button, Checkbox, ErrorState, Field, Input, Notice, PageLoader, StatCard, Textarea } from '../../components/ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const QUEUE_LABELS = {
  maintenance: 'Maintenance (reservation expiry, outbox)',
  notifications: 'Notifications (in-app + socket)',
  emails: 'Emails (Nodemailer)',
};

function SettingsForm({ settings }) {
  const queryClient = useQueryClient();

  const initial = useMemo(
    () => ({
      platformName: settings.platformName || '',
      supportEmail: settings.supportEmail || '',
      announcement: settings.announcement || '',
      flatShippingFee: paiseToRupees(settings.flatShippingFee ?? 4900),
      freeShippingThreshold: paiseToRupees(settings.freeShippingThreshold ?? 99900),
      defaultCommissionRate: String(settings.defaultCommissionRate ?? 10),
      defaultTaxRate: String(settings.defaultTaxRate ?? 18),
      reservationMinutes: String(settings.reservationMinutes ?? 15),
      returnWindowDays: String(settings.returnWindowDays ?? 7),
      maintenanceMode: Boolean(settings.maintenanceMode),
    }),
    [settings],
  );

  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const set = (field) => (event) => setForm((prev) => ({ ...prev, [field]: field === 'maintenanceMode' ? event.target.checked : event.target.value }));

  const buildDiff = () => {
    const diff = {};
    for (const key of ['platformName', 'supportEmail', 'announcement']) {
      const next = form[key].trim();
      if (next !== (initial[key] || '')) diff[key] = next;
    }
    for (const key of ['flatShippingFee', 'freeShippingThreshold']) {
      if (rupeesToPaise(form[key] === '' ? 0 : form[key]) !== rupeesToPaise(initial[key])) diff[key] = rupeesToPaise(form[key] === '' ? 0 : form[key]);
    }
    for (const key of ['defaultCommissionRate', 'defaultTaxRate', 'reservationMinutes', 'returnWindowDays']) {
      if (Number(form[key]) !== Number(initial[key])) diff[key] = Number(form[key]);
    }
    if (form.maintenanceMode !== initial.maintenanceMode) diff.maintenanceMode = form.maintenanceMode;
    return diff;
  };

  const validate = () => {
    const next = {};
    if (form.platformName.trim().length < 2) next.platformName = 'Platform name must be at least 2 characters';
    if (!EMAIL_RE.test(form.supportEmail.trim())) next.supportEmail = 'Enter a valid support email address';
    if (form.announcement.trim().length > 300) next.announcement = 'Keep the announcement under 300 characters';
    for (const key of ['flatShippingFee', 'freeShippingThreshold']) {
      if (form[key] === '' || !Number.isFinite(Number(form[key])) || rupeesToPaise(form[key]) < 0) next[key] = 'Enter an amount of ₹0 or more';
    }
    if (Number(form.flatShippingFee) > 0 && Number(form.freeShippingThreshold) > 0 && Number(form.freeShippingThreshold) < Number(form.flatShippingFee)) {
      next.freeShippingThreshold = 'Free-shipping threshold should not be lower than the flat shipping fee';
    }
    if (form.defaultCommissionRate === '' || !Number.isFinite(Number(form.defaultCommissionRate)) || Number(form.defaultCommissionRate) < 0 || Number(form.defaultCommissionRate) > 50) {
      next.defaultCommissionRate = 'Commission must be between 0% and 50%';
    }
    if (form.defaultTaxRate === '' || !Number.isFinite(Number(form.defaultTaxRate)) || Number(form.defaultTaxRate) < 0 || Number(form.defaultTaxRate) > 50) {
      next.defaultTaxRate = 'GST must be between 0% and 50%';
    }
    const reservation = Number(form.reservationMinutes);
    if (!Number.isInteger(reservation) || reservation < 3 || reservation > 120) next.reservationMinutes = 'Use a whole number of minutes between 3 and 120';
    const returnDays = Number(form.returnWindowDays);
    if (!Number.isInteger(returnDays) || returnDays < 0 || returnDays > 60) next.returnWindowDays = 'Use a whole number of days between 0 and 60';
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
      unwrap(await api.put('/admin/settings', diff));
      toast.success('Marketplace settings updated. Changes apply to new quotes and checkouts immediately.', 'Settings saved');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['public-settings'] }),
      ]);
    } catch (error) {
      setServerError(apiErrorMessage(error, 'We could not save the settings.'));
    } finally {
      setSaving(false);
    }
  };

  const dirty = Object.keys(buildDiff()).length > 0;
  const announcementLeft = 300 - form.announcement.trim().length;

  return (
    <form onSubmit={save} noValidate className="space-y-6">
      {serverError && <Notice tone="error">{serverError}</Notice>}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-2xl text-forest-950">
              <Settings2 className="h-5 w-5 text-clay-600" /> Marketplace identity
            </h2>
            <p className="mt-1 text-xs text-muted">Shown across the storefront, transactional emails and invoices.</p>
            <div className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Platform name" htmlFor="set-platform-name" required error={errors.platformName}>
                  <Input id="set-platform-name" value={form.platformName} onChange={set('platformName')} maxLength={80} />
                </Field>
                <Field label="Support email" htmlFor="set-support-email" required error={errors.supportEmail}>
                  <Input id="set-support-email" type="email" value={form.supportEmail} onChange={set('supportEmail')} maxLength={160} />
                </Field>
              </div>
              <Field
                label="Storefront announcement"
                htmlFor="set-announcement"
                error={errors.announcement}
                hint={`${announcementLeft} characters left. Leave blank to hide the announcement banner.`}
              >
                <Textarea id="set-announcement" rows={3} value={form.announcement} onChange={set('announcement')} maxLength={300} placeholder="e.g. Free shipping on orders above ₹999 · Festive dispatch times" />
              </Field>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-2xl text-forest-950">
              <Truck className="h-5 w-5 text-clay-600" /> Pricing, shipping & tax
            </h2>
            <p className="mt-1 text-xs text-muted">
              Defaults used by the server-side pricing engine for new checkouts. Existing orders keep the totals they were placed with.
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field label="Flat shipping fee per vendor (₹)" htmlFor="set-flat-shipping" required error={errors.flatShippingFee} hint="0 = free shipping everywhere.">
                <Input id="set-flat-shipping" type="number" min="0" step="0.01" value={form.flatShippingFee} onChange={set('flatShippingFee')} />
              </Field>
              <Field label="Free-shipping threshold (₹)" htmlFor="set-free-threshold" required error={errors.freeShippingThreshold} hint="A vendor’s shipment ships free at or above this item subtotal.">
                <Input id="set-free-threshold" type="number" min="0" step="0.01" value={form.freeShippingThreshold} onChange={set('freeShippingThreshold')} />
              </Field>
              <Field label="Default commission rate (%)" htmlFor="set-commission" required error={errors.defaultCommissionRate} hint="Used for vendors without a custom rate. 0–50%.">
                <Input id="set-commission" type="number" min="0" max="50" step="0.01" value={form.defaultCommissionRate} onChange={set('defaultCommissionRate')} />
              </Field>
              <Field label="Default GST rate (%)" htmlFor="set-tax" required error={errors.defaultTaxRate} hint="Applied to discounted item totals. 0–50%.">
                <Input id="set-tax" type="number" min="0" max="50" step="0.01" value={form.defaultTaxRate} onChange={set('defaultTaxRate')} />
              </Field>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-2xl text-forest-950">
              <Wrench className="h-5 w-5 text-clay-600" /> Checkout & returns
            </h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Field
                label="Payment reservation window (minutes)"
                htmlFor="set-reservation"
                required
                error={errors.reservationMinutes}
                hint="How long stock is held for an unpaid order before it expires and is released. 3–120 minutes."
              >
                <Input id="set-reservation" type="number" min="3" max="120" step="1" value={form.reservationMinutes} onChange={set('reservationMinutes')} />
              </Field>
              <Field
                label="Return window (days after delivery)"
                htmlFor="set-return-window"
                required
                error={errors.returnWindowDays}
                hint="How long customers can request a refund after an item is delivered. 0–60 days."
              >
                <Input id="set-return-window" type="number" min="0" max="60" step="1" value={form.returnWindowDays} onChange={set('returnWindowDays')} />
              </Field>
            </div>
          </section>
        </div>

        <aside className="space-y-5 xl:sticky xl:top-24 xl:self-start">
          <section className="card p-5">
            <h2 className="text-lg text-forest-950">Save settings</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">Every change is recorded in the audit log with the previous values.</p>
            <Button type="submit" className="mt-4 w-full" loading={saving} disabled={!dirty} data-testid="save-settings">
              <Save className="h-4 w-4" /> Save settings
            </Button>
            {dirty && <p className="mt-3 text-center text-[11px] font-medium text-clay-700">You have unsaved changes.</p>}
            <dl className="mt-5 space-y-2 border-t border-line/70 pt-4 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted">Currency</dt>
                <dd className="font-medium text-ink/80">{settings.currency || 'INR'} (amounts stored in paise)</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Last updated</dt>
                <dd className="font-medium text-ink/80">{settings.updatedAt ? formatDateTime(settings.updatedAt) : 'Defaults'}</dd>
              </div>
            </dl>
          </section>

          <section className={clsx('card p-5', form.maintenanceMode && 'border-clay-300 bg-clay-50/60')}>
            <h2 className="text-lg text-forest-950">Maintenance mode</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              Shows a maintenance banner and blocks new checkouts while keeping existing orders, payments and dashboards reachable.
            </p>
            <div className="mt-4">
              <Checkbox label="Enable maintenance mode" checked={form.maintenanceMode} onChange={set('maintenanceMode')} />
            </div>
            {form.maintenanceMode && (
              <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-clay-700">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Customers will not be able to start new checkouts until this is switched off.
              </p>
            )}
          </section>
        </aside>
      </div>
    </form>
  );
}

function QueueHealthPanel() {
  const { data, isLoading, error, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['admin-queues'],
    queryFn: async () => unwrap(await api.get('/admin/queues')),
    refetchInterval: 20000,
  });

  const counts = data?.counts || {};
  const failedJobs = data?.failedJobs || [];
  const totalFailed = Object.values(counts).reduce((sum, entry) => sum + (entry?.error ? 0 : entry?.failed || 0), 0);
  const totalActive = Object.values(counts).reduce((sum, entry) => sum + (entry?.error ? 0 : (entry?.active || 0) + (entry?.waiting || 0)), 0);
  const totalDelayed = Object.values(counts).reduce((sum, entry) => sum + (entry?.error ? 0 : entry?.delayed || 0), 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl text-forest-950">
            <Activity className="h-5 w-5 text-clay-600" /> Background queues
          </h2>
          <p className="mt-1 text-xs text-muted">
            BullMQ workers handle reservation expiry, notifications and email delivery. {dataUpdatedAt ? `Updated ${formatDateTime(dataUpdatedAt)} · refreshes every 20s.` : 'Refreshes every 20s.'}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCcw className={clsx('h-3.5 w-3.5', isFetching && 'animate-spin')} /> Refresh
        </Button>
      </div>

      {isLoading ? (
        <PageLoader label="Checking queue health…" />
      ) : error ? (
        <ErrorState error={apiErrorMessage(error, 'Queue status is unavailable. Make sure Redis and the worker process are running.')} onRetry={refetch} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Queued / active jobs" value={totalActive} hint="Waiting to be picked up or in progress" />
            <StatCard label="Delayed jobs" value={totalDelayed} hint="Scheduled — e.g. reservation expiry timers" />
            <StatCard label="Failed jobs" value={totalFailed} hint="Retained for 7 days for inspection" tone={totalFailed > 0 ? 'clay' : 'default'} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {Object.entries(QUEUE_LABELS).map(([key, label]) => {
              const entry = counts[key];
              return (
                <div key={key} className="card p-4">
                  <p className="text-sm font-semibold text-forest-950">{label}</p>
                  {!entry || entry.error ? (
                    <p className="mt-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-800">
                      {entry?.error || 'Queue not reported'}
                    </p>
                  ) : (
                    <dl className="mt-3 grid grid-cols-5 gap-1.5 text-center text-xs">
                      {[
                        ['waiting', 'Waiting'],
                        ['active', 'Active'],
                        ['delayed', 'Delayed'],
                        ['completed', 'Done'],
                        ['failed', 'Failed'],
                      ].map(([stat, statLabel]) => (
                        <div key={stat} className="rounded-xl bg-ivory/70 px-1 py-2">
                          <dd className={clsx('font-display text-xl leading-none', stat === 'failed' && entry[stat] > 0 ? 'text-clay-700' : 'text-forest-950')}>{entry[stat] ?? 0}</dd>
                          <dt className="mt-1 text-[10px] uppercase tracking-wide text-muted">{statLabel}</dt>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              );
            })}
          </div>

          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
              <div>
                <h3 className="text-lg text-forest-950">Recent failed jobs</h3>
                <p className="mt-0.5 text-xs text-muted">Most recent failures across all queues. Fix the cause and they will be retried by the worker sweep where applicable.</p>
              </div>
              <span className="text-xs font-semibold text-muted">{failedJobs.length} shown</span>
            </div>
            {failedJobs.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">No failed jobs — all queues are healthy.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line/70 bg-ivory/60 text-[11px] uppercase tracking-[0.12em] text-muted">
                      <th className="px-5 py-2.5 font-semibold">Queue</th>
                      <th className="px-4 py-2.5 font-semibold">Job</th>
                      <th className="px-4 py-2.5 font-semibold">Attempts</th>
                      <th className="px-4 py-2.5 font-semibold">Failed at</th>
                      <th className="px-5 py-2.5 font-semibold">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {failedJobs.map((job, index) => (
                      <tr key={`${job.queue}-${job.id ?? index}`} className="align-top">
                        <td className="px-5 py-3 text-xs font-semibold text-forest-900">{job.queue}</td>
                        <td className="px-4 py-3 text-xs">
                          {job.error ? (
                            <span className="text-red-700">Unavailable: {job.error}</span>
                          ) : (
                            <>
                              <p className="font-mono text-ink/85">{job.name}</p>
                              <p className="mt-0.5 font-mono text-[11px] text-muted">#{job.id}</p>
                            </>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-ink/75">{job.attemptsMade ?? '—'}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-ink/75">{job.failedAt ? formatDateTime(job.failedAt) : '—'}</td>
                        <td className="max-w-md px-5 py-3 text-xs leading-relaxed text-red-800">{job.failedReason || job.error || 'Unknown error'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default function AdminSettingsPage() {
  const { data: settings, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: async () => unwrap(await api.get('/admin/settings')).settings,
  });

  return (
    <div className="space-y-8">
      <div>
        <p className="label-caps text-clay-600">Configuration</p>
        <h1 className="mt-1 text-3xl text-forest-950 sm:text-4xl">Settings & queues</h1>
        <p className="mt-1.5 text-sm text-muted">Marketplace-wide pricing rules, checkout windows, maintenance mode and background worker health.</p>
      </div>

      {isLoading ? (
        <PageLoader label="Loading settings…" />
      ) : error ? (
        <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
      ) : settings ? (
        <SettingsForm key={settings.updatedAt || 'settings'} settings={settings} />
      ) : null}

      <div className="border-t border-line pt-8">
        <QueueHealthPanel />
      </div>
    </div>
  );
}
