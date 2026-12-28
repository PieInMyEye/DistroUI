import { cn } from '../lib/utils';

/**
 * Shell placeholder shown while the API meta is bootstrapping and while
 * a lazily-imported view's chunk is still downloading. It mirrors the
 * real layout (page title, toolbar, card rows) so the switch to live
 * content does not jump, and it keeps `skeleton` sweep animation
 * (disabled under prefers-reduced-motion in globals.css).
 */
export default function ViewSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 flex-col gap-4 overflow-hidden px-1 py-2',
        className,
      )}
      role="status"
      aria-label="Loading view"
    >
      <span className="sr-only">Loading view…</span>
      <div className="flex flex-col gap-2 px-1" aria-hidden="true">
        <div className="skeleton h-8 w-52 rounded-md" />
        <div className="skeleton h-4 w-80 max-w-full rounded" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <div key={index} className="skeleton h-28 rounded-lg" />
        ))}
      </div>
      <div className="skeleton min-h-0 flex-1 rounded-lg" />
    </div>
  );
}
