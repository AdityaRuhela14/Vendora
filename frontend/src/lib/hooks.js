import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from './api';

/** Public storefront settings (announcement, shipping hints, maintenance flag). */
export function usePublicSettings() {
  return useQuery({
    queryKey: ['public-settings'],
    queryFn: async () => unwrap(await api.get('/settings/public')).settings,
    staleTime: 5 * 60 * 1000,
  });
}

/** Public active category list. */
export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async () => unwrap(await api.get('/categories')).categories,
    staleTime: 5 * 60 * 1000,
  });
}

/** Unread notification counter for the header bells. */
export function useUnreadCount(enabled) {
  return useQuery({
    queryKey: ['unread'],
    queryFn: async () => unwrap(await api.get('/notifications', { params: { limit: 1, unreadOnly: 'true' } })).unreadCount,
    enabled,
    refetchInterval: 60000,
  });
}

/** Triggers a browser download for an authenticated binary endpoint (e.g. invoice PDF). */
export async function downloadFile(url, filename) {
  const response = await api.get(url, { responseType: 'blob' });
  const blobUrl = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
}
