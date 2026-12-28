import { useEffect, useState } from 'react';

/**
 * Persisted boolean flag (localStorage; storage is optional).
 * Missing keys fall back to *fallback*, so a fresh visitor sees the
 * full layout. Used for pane visibility and collapsible panels.
 */
/**
 * Persisted string choice (localStorage; storage is optional).
 * Unknown saved values fall back to *fallback*, so a renamed option can
 * never leave a view in a state it no longer has.
 */
export function usePersistedString<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return allowed.includes(saved as T) ? (saved as T) : fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      /* storage is optional */
    }
  }, [key, value]);
  return [value, setValue];
}

export function usePersistedBool(
  key: string,
  fallback: boolean,
): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return saved === null ? fallback : saved === 'true';
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      /* storage is optional */
    }
  }, [key, value]);
  return [value, setValue];
}
