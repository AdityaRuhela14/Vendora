import { create } from 'zustand';
import { api, unwrap, apiErrorMessage } from '../lib/api';

export const EMPTY_CART = {
  items: [],
  summary: { itemCount: 0, distinctCount: 0, subtotal: 0, savings: 0, hasIssues: false },
};

/**
 * Server-authoritative cart state. Line prices, coupon discounts, tax and shipping
 * all come from /cart and /cart/preview — nothing is computed in the browser.
 */
export const useCartStore = create((set, get) => ({
  cart: EMPTY_CART,
  quote: null,
  couponCode: '',
  loading: false,
  loaded: false,
  busySku: null,

  async fetchCart() {
    set({ loading: true });
    try {
      const { cart } = unwrap(await api.get('/cart'));
      set({ cart, loaded: true, loading: false });
      await get().refreshQuote();
    } catch {
      set({ loading: false });
    }
  },

  async refreshQuote(code = get().couponCode) {
    const { cart } = get();
    if (!cart.items.length) {
      set({ quote: null, couponCode: '' });
      return null;
    }
    try {
      const { quote } = unwrap(await api.post('/cart/preview', { couponCode: code || '' }));
      set({ quote, couponCode: code || '' });
      return quote;
    } catch {
      return null;
    }
  },

  async addItem(skuId, quantity = 1) {
    set({ busySku: skuId });
    try {
      const { cart } = unwrap(await api.post('/cart/items', { skuId, quantity }));
      set({ cart, loaded: true });
      await get().refreshQuote();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: apiErrorMessage(error) };
    } finally {
      set({ busySku: null });
    }
  },

  async updateItem(skuId, quantity) {
    set({ busySku: skuId });
    try {
      const { cart } = unwrap(await api.patch(`/cart/items/${skuId}`, { quantity }));
      set({ cart });
      await get().refreshQuote();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: apiErrorMessage(error) };
    } finally {
      set({ busySku: null });
    }
  },

  async removeItem(skuId) {
    set({ busySku: skuId });
    try {
      const { cart } = unwrap(await api.delete(`/cart/items/${skuId}`));
      set({ cart });
      await get().refreshQuote();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: apiErrorMessage(error) };
    } finally {
      set({ busySku: null });
    }
  },

  async applyCoupon(code) {
    const normalized = String(code || '').trim().toUpperCase();
    return get().refreshQuote(normalized);
  },

  reset() {
    set({ cart: EMPTY_CART, quote: null, couponCode: '', loading: false, loaded: false, busySku: null });
  },
}));
