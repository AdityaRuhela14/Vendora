import { useEffect, useState, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Leaf, Loader2, Star, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

const BUTTON_VARIANTS = {
  primary:
    'bg-forest-900 text-ivory hover:bg-forest-800 active:bg-forest-950 shadow-[0_12px_26px_-16px_rgba(22,52,43,0.95)]',
  accent: 'bg-clay-600 text-white hover:bg-clay-700 active:bg-clay-700',
  secondary: 'border border-forest-900/15 bg-cream text-forest-900 hover:border-forest-900/40 hover:bg-white',
  outline: 'border border-line bg-transparent text-ink hover:border-forest-900/35 hover:bg-cream',
  ghost: 'bg-transparent text-ink/75 hover:bg-sand/70 hover:text-ink',
  danger: 'bg-red-600 text-white hover:bg-red-700',
  soft: 'border border-forest-100 bg-forest-50 text-forest-800 hover:bg-forest-100',
  clay: 'border border-clay-100 bg-clay-50 text-clay-700 hover:bg-clay-100',
};

const BUTTON_SIZES = {
  xs: 'h-8 gap-1 rounded-full px-3 text-xs',
  sm: 'h-9 gap-1.5 rounded-full px-4 text-[13px]',
  md: 'h-11 gap-2 rounded-full px-5 text-sm',
  lg: 'h-13 gap-2 rounded-full px-7 text-[15px]',
  icon: 'h-10 w-10 justify-center rounded-full',
  'icon-sm': 'h-8 w-8 justify-center rounded-full',
};

export function Button({
  as: Comp = 'button',
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}) {
  return (
    <Comp
      type={Comp === 'button' ? type : undefined}
      disabled={Comp === 'button' ? disabled || loading : undefined}
      aria-busy={loading || undefined}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center font-semibold transition-all duration-200 disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {children}
    </Comp>
  );
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

export function Field({ label, htmlFor, required, hint, error, className, children }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="field-label">
          {label}
          {required && <span className="ml-0.5 text-clay-600">*</span>}
        </label>
      )}
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}

export function Input({ className, ...rest }) {
  return <input className={clsx('input-base', className)} {...rest} />;
}

export function Textarea({ className, rows = 4, ...rest }) {
  return <textarea rows={rows} className={clsx('input-base resize-y leading-relaxed', className)} {...rest} />;
}

export function Select({ className, children, ...rest }) {
  return (
    <select className={clsx('input-base appearance-none bg-[length:16px] pr-9', className)} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({ label, className, ...rest }) {
  return (
    <label className={clsx('inline-flex cursor-pointer items-center gap-2 text-sm text-ink/85', className)}>
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-line accent-forest-800"
        {...rest}
      />
      {label}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Badge / pills
// ---------------------------------------------------------------------------

const BADGE_TONES = {
  neutral: 'border-line bg-sand/80 text-ink/75',
  green: 'border-forest-100 bg-forest-50 text-forest-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-800',
  blue: 'border-sky-200 bg-sky-50 text-sky-800',
  clay: 'border-clay-100 bg-clay-50 text-clay-700',
  red: 'border-red-200 bg-red-50 text-red-700',
  dark: 'border-forest-900 bg-forest-900 text-ivory',
  outline: 'border-forest-900/20 bg-transparent text-forest-900',
};

export function Badge({ tone = 'neutral', className, children }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide',
        BADGE_TONES[tone] || BADGE_TONES.neutral,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function StatusBadge({ meta, className }) {
  return (
    <Badge tone={meta.tone} className={className}>
      {meta.label}
    </Badge>
  );
}

export function Pill({ active, children, className, ...rest }) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex h-9 shrink-0 items-center rounded-full border px-4 text-[13px] font-semibold transition-colors',
        active
          ? 'border-forest-900 bg-forest-900 text-ivory'
          : 'border-line bg-cream text-ink/70 hover:border-forest-900/30 hover:text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Feedback & loading
// ---------------------------------------------------------------------------

export function Spinner({ className }) {
  return <Loader2 className={clsx('h-5 w-5 animate-spin text-forest-700', className)} aria-hidden="true" />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-sm text-muted" role="status">
      <Spinner className="h-6 w-6" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-ivory text-forest-700">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="text-xl text-forest-950">{title}</h3>
      {description && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, title = 'We couldn’t load this', onRetry, className }) {
  return (
    <div className={clsx('flex flex-col items-center justify-center rounded-2xl border border-red-100 bg-red-50/60 px-6 py-10 text-center', className)} role="alert">
      <AlertTriangle className="mb-3 h-6 w-6 text-red-600" aria-hidden="true" />
      <h3 className="text-lg text-forest-950">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-red-800/80">{error || 'Please try again in a moment.'}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Skeleton({ className }) {
  return <div className={clsx('skeleton', className)} aria-hidden="true" />;
}

export function SafeImage({ src, alt = '', className, ...rest }) {
  // Remember which src failed rather than a boolean, so a new src gets a fresh try
  // without needing an effect to reset state.
  const [failedSrc, setFailedSrc] = useState(null);
  const failed = Boolean(src) && failedSrc === src;

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt || 'Image unavailable'}
        className={clsx('flex items-center justify-center bg-linear-to-br from-sand via-ivory to-forest-50 text-forest-900/20', className)}
      >
        <Leaf className="h-9 w-9" aria-hidden="true" />
      </div>
    );
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailedSrc(src)} className={className} {...rest} />;
}

export function StarRating({ value = 0, size = 14, showValue = false, count, className }) {
  const rounded = Math.round(value);
  return (
    <span className={clsx('inline-flex items-center gap-1', className)} aria-label={`Rated ${Number(value).toFixed(1)} out of 5`}>
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            style={{ width: size, height: size }}
            className={clsx(n <= rounded ? 'fill-gold text-gold' : 'fill-transparent text-forest-900/20')}
            strokeWidth={1.6}
          />
        ))}
      </span>
      {showValue && <span className="text-xs font-semibold text-ink/80">{Number(value || 0).toFixed(1)}</span>}
      {count !== undefined && <span className="text-xs text-muted">({count})</span>}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

const MODAL_SIZES = { sm: 'sm:max-w-md', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };

export function Modal({ open, onClose, title, description, children, footer, size = 'md', hideClose = false }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Dialog'}>
      <button type="button" aria-label="Close dialog" className="absolute inset-0 cursor-default bg-forest-950/55 backdrop-blur-[2px]" onClick={onClose} tabIndex={-1} />
      <div className={clsx('relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-cream shadow-lift animate-rise sm:rounded-3xl', MODAL_SIZES[size])}>
        {(title || !hideClose) && (
          <div className="flex items-start justify-between gap-4 border-b border-line/70 px-6 py-5">
            <div>
              {title && <h2 className="text-2xl leading-tight text-forest-950">{title}</h2>}
              {description && <p className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-sand hover:text-ink"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
        )}
        <div className="px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line/70 bg-ivory/50 px-6 py-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export function Pagination({ page = 1, totalPages = 1, onChange, className }) {
  if (!totalPages || totalPages <= 1) return null;
  const pages = [];
  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  const end = Math.min(totalPages, start + 4);
  for (let p = start; p <= end; p += 1) pages.push(p);
  return (
    <nav className={clsx('flex items-center justify-center gap-1.5', className)} aria-label="Pagination">
      <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      {pages.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          aria-current={p === page ? 'page' : undefined}
          className={clsx(
            'h-8 min-w-8 rounded-full px-2 text-[13px] font-semibold transition-colors',
            p === page ? 'bg-forest-900 text-ivory' : 'text-ink/70 hover:bg-sand',
          )}
        >
          {p}
        </button>
      ))}
      <Button variant="outline" size="icon-sm" disabled={page >= totalPages} onClick={() => onChange(page + 1)} aria-label="Next page">
        <ChevronRight className="h-4 w-4" />
      </Button>
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Misc helpers
// ---------------------------------------------------------------------------

export function SectionHeading({ eyebrow, title, description, action, align = 'left', className }) {
  return (
    <div className={clsx('flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', align === 'center' && 'sm:flex-col sm:items-center sm:text-center', className)}>
      <div className={clsx('max-w-2xl', align === 'center' && 'mx-auto text-center')}>
        {eyebrow && <p className="label-caps mb-2 text-clay-600">{eyebrow}</p>}
        <h2 className="text-3xl leading-[1.1] text-forest-950 sm:text-4xl">{title}</h2>
        {description && <p className="mt-3 text-[15px] leading-relaxed text-muted">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'default', className }) {
  const tones = {
    default: 'bg-cream border-line',
    forest: 'bg-forest-900 border-forest-900 text-ivory',
    clay: 'bg-clay-50 border-clay-100',
  };
  return (
    <div className={clsx('rounded-2xl border p-5 shadow-soft', tones[tone], className)}>
      <div className="flex items-center justify-between gap-3">
        <p className={clsx('label-caps', tone === 'forest' ? 'text-ivory/60' : 'text-muted')}>{label}</p>
        {Icon && <Icon className={clsx('h-4 w-4', tone === 'forest' ? 'text-ivory/60' : 'text-forest-700/70')} aria-hidden="true" />}
      </div>
      <p className={clsx('mt-2 font-display text-[28px] leading-none tracking-tight', tone === 'forest' ? 'text-ivory' : 'text-forest-950')}>{value}</p>
      {hint && <p className={clsx('mt-2 text-xs', tone === 'forest' ? 'text-ivory/60' : 'text-muted')}>{hint}</p>}
    </div>
  );
}

export function Notice({ tone = 'info', title, children, className, action }) {
  const tones = {
    info: 'border-forest-100 bg-forest-50 text-forest-900',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    error: 'border-red-200 bg-red-50 text-red-900',
    clay: 'border-clay-100 bg-clay-50 text-clay-700',
  };
  return (
    <div className={clsx('flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm', tones[tone] || tones.info, className)} role={tone === 'error' ? 'alert' : undefined}>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={clsx('leading-relaxed', title && 'mt-0.5 opacity-90')}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

// Simple tabs (controlled): items = [{ value, label, count? }]
export function Tabs({ items, value, onChange, className }) {
  return (
    <div className={clsx('no-scrollbar flex gap-1.5 overflow-x-auto', className)} role="tablist">
      {items.map((item) => (
        <Pill key={item.value} active={item.value === value} onClick={() => onChange(item.value)} role="tab" aria-selected={item.value === value}>
          {item.label}
          {item.count !== undefined && (
            <span className={clsx('ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold', item.value === value ? 'bg-ivory/20 text-ivory' : 'bg-sand text-ink/60')}>{item.count}</span>
          )}
        </Pill>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Lightweight confirm dialog context
// ---------------------------------------------------------------------------

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const [busy, setBusy] = useState(false);

  const confirm = (options) => new Promise((resolve) => setRequest({ ...options, resolve }));

  const close = (result) => {
    request?.resolve(result);
    setRequest(null);
    setBusy(false);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal
        open={Boolean(request)}
        onClose={() => !busy && close(false)}
        title={request?.title || 'Are you sure?'}
        description={request?.description}
        size="sm"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => close(false)} disabled={busy}>
              {request?.cancelLabel || 'Cancel'}
            </Button>
            <Button
              variant={request?.tone === 'danger' ? 'danger' : 'primary'}
              size="sm"
              loading={busy}
              onClick={async () => {
                if (!request?.onConfirm) return close(true);
                setBusy(true);
                try {
                  await request.onConfirm();
                  close(true);
                } catch {
                  close(false);
                }
              }}
            >
              {request?.confirmLabel || 'Confirm'}
            </Button>
          </>
        }
      >
        {request?.body || <p className="text-sm leading-relaxed text-muted">This action will be applied immediately.</p>}
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used inside ConfirmProvider');
  return ctx;
}
