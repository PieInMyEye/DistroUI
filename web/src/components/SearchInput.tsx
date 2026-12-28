import { Loader2, Search, X } from 'lucide-react';
import { useRef } from 'react';
import { cn } from '../lib/utils';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  clearLabel?: string;
  loading?: boolean;
  autoFocus?: boolean;
  size?: 'sm' | 'default';
  shortcutHint?: string;
  className?: string;
}

/**
 * Shared toolbar search field with a crisp leading Search/Loader icon,
 * focus ring, optional keyboard hint, and clean clear button.
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  clearLabel = 'Clear search',
  loading = false,
  autoFocus = false,
  size = 'default',
  shortcutHint,
  className,
}: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div
      className={cn(
        'group relative flex min-w-36 items-center gap-2 rounded-full border border-border bg-card transition-[border-color,box-shadow] duration-150 focus-within:border-accent-blue focus-within:ring-2 focus-within:ring-accent/45',
        size === 'sm' ? 'h-7 px-2.5' : 'h-8 px-3',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 text-faint transition-colors group-focus-within:text-accent-blue"
      >
        {loading ? (
          <Loader2
            size={size === 'sm' ? 13 : 14}
            className="animate-[spin_0.9s_linear_infinite]"
            aria-hidden="true"
          />
        ) : (
          <Search size={size === 'sm' ? 13 : 14} aria-hidden="true" />
        )}
      </span>
      <input
        ref={inputRef}
        type="search"
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.stopPropagation();
            onChange('');
          }
        }}
        className={cn(
          'min-w-0 flex-1 border-0 bg-transparent text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden',
          size === 'sm' ? 'text-[12.5px]' : 'text-[13px]',
        )}
      />
      {!value && shortcutHint && (
        <kbd
          aria-hidden="true"
          className="hidden shrink-0 rounded-[4px] border border-border px-1 py-px text-[10px] leading-none text-faint group-focus-within:hidden sm:inline-block"
        >
          {shortcutHint}
        </kbd>
      )}
      {value && (
        <button
          type="button"
          aria-label={clearLabel}
          title={clearLabel}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-ink',
            size === 'sm' ? 'size-4.5' : 'size-5',
          )}
        >
          <X size={size === 'sm' ? 12 : 14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
