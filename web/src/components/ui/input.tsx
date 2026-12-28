import * as React from 'react';
import { cn } from '@/lib/utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      className={cn(
        'flex h-8 w-full rounded-[8px] border border-[var(--divider-soft)] bg-card px-3 py-1 text-[13px] text-ink shadow-none transition-colors outline-offset-2 placeholder:text-faint hover:border-[var(--input)] focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
