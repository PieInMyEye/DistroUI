import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { cn } from '../lib/utils';

/**
 * Toast feedback lives outside the app shell: status messages are the
 * most frequent state change in the UI, and keeping them in `App` used
 * to re-render every mounted view for each notification. The provider
 * owns the queue and exposes one stable `notify` callback, so a toast
 * only ever re-renders the toast strip itself.
 */

export type ToastKind = 'ok' | 'error' | 'info';

export type Notify = (message: string, kind?: ToastKind) => void;

const ToastContext = createContext<Notify>(() => {});

/** Stable notify callback for the current tree. */
export function useNotify(): Notify {
  return useContext(ToastContext);
}

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

let toastCounter = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback<Notify>((message, kind = 'ok') => {
    const id = ++toastCounter;
    setToasts((current) => [...current.slice(-3), { id, message, kind }]);
    window.setTimeout(
      () => setToasts((current) => current.filter((toast) => toast.id !== id)),
      4500,
    );
  }, []);

  return (
    <ToastContext.Provider value={notify}>
      {children}
      <div
        className="fixed right-4 bottom-4 z-[60] flex max-w-[min(420px,calc(100vw-32px))] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            // Ink/background flip with the theme, so the label keeps
            // contrast in dark mode instead of white-on-near-white.
            className={cn(
              'toast-in rounded-[11px] border border-border px-3.5 py-2.5 text-[13px] shadow-pop',
              'text-[var(--background)]',
              toast.kind === 'error'
                ? 'bg-accent-red'
                : toast.kind === 'info'
                  ? 'bg-[var(--text-secondary)]'
                  : 'bg-ink',
            )}
          >
            {toast.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
