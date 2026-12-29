import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore } from '../store/toastStore';

const ICONS = { success: CheckCircle2, error: XCircle, info: Info };
const TONES = {
  success: 'border-forest-200 bg-forest-900 text-ivory',
  error: 'border-red-200 bg-white text-red-950',
  info: 'border-line bg-cream text-ink',
};

export default function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);
  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-6 sm:items-end" aria-live="polite">
      {toasts.map((t) => {
        const Icon = ICONS[t.tone] || Info;
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border px-4 py-3 shadow-lift animate-rise ${TONES[t.tone] || TONES.info}`}
          >
            <Icon className={`mt-0.5 h-4.5 w-4.5 shrink-0 ${t.tone === 'success' ? 'text-forest-200' : t.tone === 'error' ? 'text-red-600' : 'text-clay-600'}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              {t.title && <p className="text-sm font-semibold">{t.title}</p>}
              {t.message && <p className={`text-[13px] leading-snug ${t.tone === 'success' ? 'text-ivory/80' : 'opacity-80'}`}>{t.message}</p>}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification" className="rounded-full p-1 opacity-60 transition-opacity hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
