import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import { cn } from '../lib/utils';
import {
  COMPANION_PANE_MIN,
  DETAIL_WIDTH_DEFAULT,
  DETAIL_WIDTH_MIN,
  detailWidthMax,
} from '../useDetailWidth';

/**
 * The one vertical drag separator for split layouts, in two unit systems:
 *
 * - `mode="px"` — a pane of a pixel width.
 *   - `side="right"` (default): dragging left widens the right-hand preview/reader pane.
 *   - `side="left"`: dragging right widens the left-hand sidebar/tree pane.
 * - `mode="percent"` — the left pane owns a percentage of the container.
 *
 * Pointer capture keeps tracking outside the thin handle; arrow keys
 * work when focused; double-click / Enter resets to the default.
 */
export type SplitterProps =
  | {
      mode: 'px';
      /** Current pane width in px. */
      width: number;
      onResize: (width: number) => void;
      /** Which pane's pixel width is controlled (default: 'right'). */
      side?: 'left' | 'right';
      min?: number;
      max?: number;
      defaultWidth?: number;
      label?: string;
      className?: string;
    }
  | {
      mode: 'percent';
      /** Percentage assigned to the pane on the left of the separator. */
      value: number;
      defaultValue: number;
      onResize: (value: number) => void;
      min?: number;
      max?: number;
      label: string;
      className?: string;
    };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export default function Splitter(props: SplitterProps) {
  const dragRef = useRef<{
    startX: number;
    startValue: number;
    parentWidth: number;
    min: number;
    max: number;
  } | null>(null);
  const isPx = props.mode === 'px';
  const side = isPx ? (props.side ?? 'right') : 'left';
  const value = isPx ? props.width : props.value;
  const min = isPx ? (props.min ?? DETAIL_WIDTH_MIN) : (props.min ?? 15);
  const max = isPx ? (props.max ?? detailWidthMax()) : (props.max ?? 85);
  const resetValue = isPx ? (props.defaultWidth ?? DETAIL_WIDTH_DEFAULT) : props.defaultValue;

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const parentWidth = event.currentTarget.parentElement?.getBoundingClientRect().width;
    if (!parentWidth) return;
    const dynamicMax = isPx
      ? (props.max ?? Math.max(min + 60, Math.round(parentWidth - 12 - COMPANION_PANE_MIN)))
      : max;
    dragRef.current = {
      startX: event.clientX,
      startValue: value,
      parentWidth,
      min,
      max: dynamicMax,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture is optional */
    }
    event.currentTarget.focus({ preventScroll: true });
    event.preventDefault();
  };

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (isPx) {
      const delta = side === 'right' ? drag.startX - event.clientX : event.clientX - drag.startX;
      props.onResize(clamp(drag.startValue + delta, drag.min, drag.max));
    } else {
      const delta = ((event.clientX - drag.startX) / drag.parentWidth) * 100;
      props.onResize(clamp(drag.startValue + delta, drag.min, drag.max));
    }
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? (isPx ? 64 : 5) : isPx ? 16 : 2;
    const page = isPx ? 120 : 10;
    const parentWidth = event.currentTarget.parentElement?.getBoundingClientRect().width;
    const dynamicMax =
      isPx && parentWidth
        ? (props.max ?? Math.max(min + 60, Math.round(parentWidth - 12 - COMPANION_PANE_MIN)))
        : max;
    const growKey = side === 'right' ? 'ArrowLeft' : 'ArrowRight';
    const shrinkKey = side === 'right' ? 'ArrowRight' : 'ArrowLeft';
    let next: number | undefined;
    switch (event.key) {
      case growKey:
        next = value + step;
        break;
      case shrinkKey:
        next = value - step;
        break;
      case 'PageUp':
        next = value + page;
        break;
      case 'PageDown':
        next = value - page;
        break;
      case 'Home':
        next = min;
        break;
      case 'End':
        next = dynamicMax;
        break;
      case 'Enter':
        next = resetValue;
        break;
      default:
        return;
    }
    event.preventDefault();
    props.onResize(clamp(next, min, dynamicMax));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={
        isPx
          ? (props.label ?? 'Resize table and preview panes')
          : props.label
      }
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      aria-valuetext={isPx ? `${Math.round(value)} pixels wide` : `${Math.round(value)}%`}
      tabIndex={0}
      title="Drag to resize · Arrow keys when focused · Double-click or Enter to reset"
      className={cn(
        'relative z-10 flex h-full cursor-col-resize touch-none select-none items-center justify-center rounded-md text-faint opacity-75 outline-none transition-colors before:absolute before:top-2 before:bottom-2 before:left-1/2 before:w-px before:bg-border after:absolute after:-inset-x-1.5 after:inset-y-0 after:content-[""] hover:bg-header hover:text-accent-blue hover:opacity-100 hover:before:bg-accent-blue focus-visible:bg-header focus-visible:text-accent-blue focus-visible:opacity-100 focus-visible:before:bg-accent-blue',
        props.className,
      )}
      onPointerDown={startDrag}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={keyResize}
      onDoubleClick={() => props.onResize(resetValue)}
    >
      <GripVertical size={14} aria-hidden="true" />
    </div>
  );
}

/** Pixel-width splitter (Search / Letters / Files layouts). */
export function PaneSplitter({
  width,
  onResize,
  side,
  min,
  max,
  defaultWidth,
  label,
  className,
}: {
  width: number;
  onResize: (width: number) => void;
  side?: 'left' | 'right';
  min?: number;
  max?: number;
  defaultWidth?: number;
  label?: string;
  className?: string;
}) {
  return (
    <Splitter
      mode="px"
      width={width}
      onResize={onResize}
      side={side}
      min={min}
      max={max}
      defaultWidth={defaultWidth}
      label={label}
      className={className}
    />
  );
}

/** Percentage splitter (letter search / file report layouts). */
export function PercentagePaneSplitter(props: {
  value: number;
  defaultValue: number;
  onResize: (value: number) => void;
  min?: number;
  max?: number;
  label: string;
  className?: string;
}) {
  return <Splitter mode="percent" {...props} />;
}
