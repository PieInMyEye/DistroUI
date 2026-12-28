import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** shadcn/ui class helper: merge conditional classes, last writer wins. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
