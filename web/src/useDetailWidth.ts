import { useEffect, useState } from 'react';

/**
 * Width (px) of a resizable detail/preview pane. Persisted per storage key
 * so users can resize the table and preview freely across reloads without
 * arbitrary narrow/wide caps.
 */
const DETAIL_WIDTH_STORAGE_KEY = 'ed-detail-width-v2';
export const DETAIL_WIDTH_DEFAULT = 580;
export const DETAIL_WIDTH_MIN = 180;
export const COMPANION_PANE_MIN = 160;
const SPLITTER_TRACK_PX = 12;

export function detailWidthMax(containerWidth?: number): number {
  const available =
    typeof containerWidth === 'number' && containerWidth > 0
      ? containerWidth - SPLITTER_TRACK_PX - COMPANION_PANE_MIN
      : typeof window !== 'undefined'
        ? window.innerWidth - 220
        : 1200;
  return Math.max(DETAIL_WIDTH_MIN + 80, Math.round(available));
}

export function clampDetailWidth(width: number, containerWidth?: number): number {
  return Math.min(detailWidthMax(containerWidth), Math.max(DETAIL_WIDTH_MIN, Math.round(width)));
}

function initialDetailWidth(storageKey: string, fallback: number): number {
  try {
    const saved = Number(window.localStorage.getItem(storageKey));
    if (Number.isFinite(saved) && saved > 0) return clampDetailWidth(saved);
  } catch {
    /* storage unavailable: fall through to the default */
  }
  return fallback;
}

export function useDetailWidth(
  storageKey: string = DETAIL_WIDTH_STORAGE_KEY,
  defaultWidth: number = DETAIL_WIDTH_DEFAULT,
): [number, (width: number) => void] {
  const [width, setWidth] = useState(() => initialDetailWidth(storageKey, defaultWidth));

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, String(width));
    } catch {
      /* storage unavailable: the width just won't persist */
    }
  }, [storageKey, width]);

  return [width, (next: number) => setWidth(clampDetailWidth(next))];
}
