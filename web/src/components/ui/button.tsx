import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/*
 * Two button grammars, one accent:
 *
 * - `default` — the blue pill. The only "primary action" shape; the full
 *   pill radius is itself the action signal.
 * - `outline` — the ghost pill: same capsule, blue hairline and blue
 *   label, transparent fill (the second CTA beside a primary pill).
 * - `secondary` — the pearl capsule: 11px radius, near-white fill, a soft
 *   3px ring. This is the utility button for dense toolbars.
 * - `ghost` — quiet text/icon action; tint only on hover.
 * - `nav` — the quiet white-on-black action for the global nav bar.
 *
 * Press is always `scale(0.95)`; labels never change colour on press.
 */
const buttonVariants = cva(
  'inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap text-[13px] font-normal tracking-[-0.014em] transition-[background-color,color,border-color,transform,filter] duration-150 outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--primary-focus)] active:scale-95 disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"]):not([width])]:size-4',
  {
    variants: {
      variant: {
        default:
          'rounded-full bg-primary text-primary-foreground hover:brightness-110',
        destructive:
          'rounded-full bg-destructive text-destructive-foreground hover:brightness-110',
        outline:
          'rounded-full border border-primary bg-transparent text-primary hover:bg-link-blue',
        secondary:
          'rounded-[11px] border-[3px] border-[var(--divider-soft)] bg-secondary text-secondary-foreground hover:bg-card hover:text-ink',
        ghost:
          'rounded-[8px] text-secondary-foreground hover:bg-muted hover:text-ink',
        nav: 'rounded-[8px] text-white/80 hover:bg-white/12 hover:text-white',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-3.5',
        sm: 'h-7 px-3 text-[12.5px]',
        lg: 'h-11 px-7 text-[15px]',
        icon: 'size-8 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}

export { Button, buttonVariants };
