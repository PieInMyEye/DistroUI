import { AlertCircle, RefreshCw } from 'lucide-react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';

/** Inline, retryable failure state for a view that cannot load its data. */
export default function ViewError({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--pill-red-border)] bg-danger-bg px-4 py-3 text-sm text-accent-red',
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </span>
      {onRetry && (
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw size={13} aria-hidden="true" /> Try again
        </Button>
      )}
    </div>
  );
}
