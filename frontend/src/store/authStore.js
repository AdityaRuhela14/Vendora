import { create } from 'zustand';
import { api, unwrap, setUnauthorizedHandler } from '../lib/api';
import { disconnectSocket } from '../lib/socket';
import { useCartStore } from './cartStore';

/**
 * Session state. The real credentials live in an httpOnly cookie; this store only
 * mirrors the public user profile returned by /auth/me.
 */
export const useAuthStore = create((set, get) => ({
  user: null,
  vendor: null,
  status: 'loading', // 'loading' | 'authenticated' | 'guest'

  async bootstrap() {
    try {
      const { user, vendor } = unwrap(await api.get('/auth/me'));
      set({ user, vendor: vendor || null, status: 'authenticated' });
      if (user.role === 'customer') useCartStore.getState().fetchCart();
    } catch {
      set({ user: null, vendor: null, status: 'guest' });
    }
  },

  async login(credentials) {
    const data = unwrap(await api.post('/auth/login', credentials));
    set({ user: data.user, vendor: null, status: 'authenticated' });
    try {
      const me = unwrap(await api.get('/auth/me'));
      set({ user: me.user, vendor: me.vendor || null });
    } catch {
      /* keep the login payload if /auth/me is momentarily unavailable */
    }
    if (data.user.role === 'customer') useCartStore.getState().fetchCart();
    return data;
  },

  async register(payload) {
    const data = unwrap(await api.post('/auth/register', payload));
    set({ user: data.user, vendor: null, status: 'authenticated' });
    useCartStore.getState().reset();
    return data;
  },

  async logout() {
    try {
      await api.post('/auth/logout');
    } catch {
      /* logging out locally still proceeds */
    }
    disconnectSocket();
    useCartStore.getState().reset();
    set({ user: null, vendor: null, status: 'guest' });
  },

  /** Refresh the cached profile (e.g. after editing it or changing password). */
  async refreshMe() {
    try {
      const { user, vendor } = unwrap(await api.get('/auth/me'));
      set({ user, vendor: vendor || null, status: 'authenticated' });
      return user;
    } catch {
      return get().user;
    }
  },

  clearSession() {
    disconnectSocket();
    useCartStore.getState().reset();
    set({ user: null, vendor: null, status: 'guest' });
  },
}));

setUnauthorizedHandler(() => {
  useAuthStore.getState().clearSession();
});

export function roleHome(role) {
  if (role === 'admin') return '/admin';
  if (role === 'vendor') return '/vendor';
  return '/account';
}
