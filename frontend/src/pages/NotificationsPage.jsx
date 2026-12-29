import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck } from 'lucide-react';
import clsx from 'clsx';
import { api, unwrap, apiErrorMessage } from '../lib/api';
import { timeAgo, titleCase } from '../lib/format';
import { toast } from '../store/toastStore';
import { Button, EmptyState, ErrorState, PageLoader, Pagination, Tabs } from '../components/ui';

export default function NotificationsPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['notifications', tab, page],
    queryFn: async () =>
      unwrap(
        await api.get('/notifications', {
          params: { page, limit: 15, ...(tab === 'unread' ? { unreadOnly: 'true' } : {}) },
        }),
      ),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
    queryClient.invalidateQueries({ queryKey: ['unread'] });
  };

  const markOne = useMutation({
    mutationFn: async (id) => unwrap(await api.patch(`/notifications/${id}/read`)),
    onSuccess: invalidate,
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  const markAll = useMutation({
    mutationFn: async () => unwrap(await api.post('/notifications/read-all')),
    onSuccess: () => {
      toast.success('All notifications marked as read.');
      invalidate();
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  const notifications = data?.notifications || [];
  const unreadCount = data?.unreadCount ?? 0;

  return (
    <div className="container-page max-w-3xl py-8 lg:py-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="label-caps mb-2 text-clay-600">Inbox</p>
          <h1 className="text-4xl text-forest-950">Notifications</h1>
          <p className="mt-1.5 text-sm text-muted">Order updates, refund decisions and marketplace announcements land here in real time.</p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => markAll.mutate()} disabled={unreadCount === 0 || markAll.isPending} loading={markAll.isPending}>
          <CheckCheck className="h-4 w-4" /> Mark all as read
        </Button>
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <Tabs
          items={[
            { value: 'all', label: 'All' },
            { value: 'unread', label: 'Unread', count: unreadCount },
          ]}
          value={tab}
          onChange={(value) => {
            setTab(value);
            setPage(1);
          }}
        />
      </div>

      <div className="mt-5">
        {isLoading ? (
          <PageLoader label="Loading notifications…" />
        ) : error ? (
          <ErrorState error={apiErrorMessage(error)} onRetry={refetch} />
        ) : notifications.length === 0 ? (
          <EmptyState
            icon={tab === 'unread' ? Bell : BellRing}
            title={tab === 'unread' ? 'You’re all caught up' : 'No notifications yet'}
            description="When your orders move, payments verify or a refund is decided, you’ll hear about it here."
            className="card"
            action={
              <Button as={Link} to="/products" variant="secondary" size="sm">
                Explore the collection
              </Button>
            }
          />
        ) : (
          <ul className="card divide-y divide-line/70 overflow-hidden">
            {notifications.map((n) => (
              <li key={n.id} className={clsx('flex items-start gap-3.5 px-5 py-4 transition-colors', !n.isRead && 'bg-forest-50/50')}>
                <span
                  className={clsx(
                    'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border',
                    n.isRead ? 'border-line bg-ivory text-muted' : 'border-forest-100 bg-forest-50 text-forest-700',
                  )}
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className={clsx('text-sm', n.isRead ? 'font-medium text-ink/80' : 'font-semibold text-forest-950')}>{n.title}</p>
                    {!n.isRead && <span className="h-2 w-2 rounded-full bg-clay-500" aria-label="Unread" />}
                    <span className="text-[11px] text-muted">· {titleCase(n.type || 'update')} · {timeAgo(n.createdAt)}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink/70">{n.message}</p>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={() => markOne.mutate(n.id)}
                    disabled={markOne.isPending}
                    className="shrink-0 rounded-full border border-line px-3 py-1 text-[11px] font-semibold text-ink/70 transition-colors hover:border-forest-900/30 hover:text-forest-900"
                  >
                    Mark read
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination page={page} totalPages={data?.pagination?.totalPages || 0} onChange={setPage} className="mt-8" />
      </div>
    </div>
  );
}
