import type { KeyboardEvent } from 'react';

/** Activate a clickable table row without hijacking keys from its controls. */
export function activateRowOnKeyboard(
  event: KeyboardEvent<HTMLElement>,
  action: () => void,
): void {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  action();
}

/** Whether a click originated on a control that owns its own action. */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    Boolean(
      target.closest(
        'button, a, input, select, textarea, [role="checkbox"], [role="option"]',
      ),
    )
  );
}

/** Text fields and media controls keep their native arrow-key behavior. */
export function isNativeKeyTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.tagName === 'VIDEO' ||
    target.tagName === 'AUDIO' ||
    target.getAttribute('role') === 'separator' ||
    target.isContentEditable
  );
}
