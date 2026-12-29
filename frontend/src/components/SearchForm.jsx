import { useState } from 'react';
import { Search } from 'lucide-react';
import { Button, Input } from './ui';

/**
 * URL-driven list search. The typed text is local state; mount with
 * `key={searchTermFromUrl}` so the field resets whenever the URL changes
 * (filter chip, clear button, back/forward navigation) without an effect.
 */
export default function SearchForm({
  initial = '',
  placeholder = 'Search…',
  ariaLabel = 'Search',
  buttonLabel = 'Search',
  onSubmit,
  className = 'flex gap-2',
  inputClassName = 'w-56',
  buttonVariant = 'secondary',
}) {
  const [text, setText] = useState(initial);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(text.trim());
      }}
      className={className}
      role="search"
    >
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={placeholder}
          className={`pl-10 ${inputClassName}`}
          aria-label={ariaLabel}
        />
      </div>
      <Button type="submit" variant={buttonVariant}>
        {buttonLabel}
      </Button>
    </form>
  );
}
