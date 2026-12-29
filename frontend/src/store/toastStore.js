import { create } from 'zustand';

let seq = 0;

export const useToastStore = create((set) => ({
  toasts: [],
  push({ tone = 'info', title, message, duration = 4500 }) {
    const id = ++seq;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, tone, title, message }] }));
    if (duration > 0) {
      setTimeout(() => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })), duration);
    }
    return id;
  },
  dismiss(id) {
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
  },
}));

export const toast = {
  success: (message, title = 'All set') => useToastStore.getState().push({ tone: 'success', title, message }),
  error: (message, title = 'Something went wrong') => useToastStore.getState().push({ tone: 'error', title, message, duration: 7000 }),
  info: (message, title = 'Heads up') => useToastStore.getState().push({ tone: 'info', title, message }),
};
