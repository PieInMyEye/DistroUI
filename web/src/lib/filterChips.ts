import { cn } from './utils';

/**
 * One chip language for every view's filter row: pill shape, one active
 * state (tinted blue), one hover. The views used to mix solid fills,
 * squares and rounds at three different sizes, so a toolbar assembled
 * itself from what looked like different component kits.
 */
export const CHIP_BASE =
  'inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-normal tracking-[-0.01em] transition-colors duration-150';

/** Chip class for a toggle in its active / inactive state. */
export function chipClass(active: boolean): string {
  return cn(
    CHIP_BASE,
    active
      ? 'border-[var(--pill-blue-border)] bg-link-blue font-semibold text-accent-blue'
      : 'border-border bg-card text-secondary-foreground hover:border-faint hover:text-ink',
  );
}
