import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { api, unwrap } from '../lib/api';
import { inr } from '../lib/format';
import { SafeImage } from './ui';

export default function SearchBox({ className, inputClassName, onNavigate }) {
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(term.trim()), 220);
    return () => clearTimeout(timer);
  }, [term]);

  const { data: suggestions = [] } = useQuery({
    queryKey: ['suggest', debounced],
    queryFn: async () => unwrap(await api.get('/products/suggest', { params: { q: debounced } })).suggestions,
    enabled: debounced.length >= 2,
    staleTime: 30000,
  });

  const submit = (event) => {
    event.preventDefault();
    const q = term.trim();
    setOpen(false);
    onNavigate?.();
    navigate(q ? `/products?search=${encodeURIComponent(q)}` : '/products');
  };

  return (
    <form onSubmit={submit} className={`relative ${className || ''}`} role="search">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input
        type="search"
        value={term}
        onChange={(event) => {
          setTerm(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 140)}
        placeholder="Search handmade, brands, gifts…"
        aria-label="Search products"
        className={`h-10 w-full rounded-full border border-line bg-cream/80 pl-10 pr-9 text-sm text-ink placeholder:text-muted/80 transition-colors focus:border-forest-500 focus:bg-white focus:outline-none ${inputClassName || ''}`}
      />
      {term && (
        <button
          type="button"
          aria-label="Clear search"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setTerm('')}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted hover:bg-sand hover:text-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {open && debounced.length >= 2 && (
        <div className="absolute left-0 right-0 top-12 z-50 overflow-hidden rounded-2xl border border-line bg-cream shadow-lift">
          {suggestions.length === 0 ? (
            <p className="px-4 py-4 text-sm text-muted">No matches for “{debounced}”. Try a maker or a material.</p>
          ) : (
            <ul>
              {suggestions.map((item) => (
                <li key={item.id}>
                  <Link
                    to={`/products/${item.slug}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      setTerm('');
                      onNavigate?.();
                    }}
                    className="flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-ivory"
                  >
                    <SafeImage src={item.image} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{item.name}</span>
                      <span className="block text-xs text-muted">{item.brand || 'Independent maker'}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-forest-900">{inr(item.minPrice)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
