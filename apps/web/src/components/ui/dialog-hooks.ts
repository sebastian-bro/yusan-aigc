// Ref-counted body scroll lock and LIFO Escape-key dismiss hook shared by Modal and Drawer primitives.
import { useEffect, useRef } from 'react';

let openDialogCount = 0;
let savedBodyOverflow: string | null = null;
const escapeStack: Array<() => void> = [];

function handleGlobalEscape(e: KeyboardEvent): void {
  if (e.key !== 'Escape' || escapeStack.length === 0) return;
  const top = escapeStack[escapeStack.length - 1];
  if (top) {
    e.stopPropagation();
    top();
  }
}

export function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (openDialogCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openDialogCount += 1;
}

export function releaseBodyScrollLock(): void {
  if (openDialogCount <= 0) return;
  openDialogCount -= 1;
  if (openDialogCount === 0 && typeof document !== 'undefined' && document.body) {
    document.body.style.overflow = savedBodyOverflow ?? '';
    savedBodyOverflow = null;
  }
}

export function getOpenDialogCount(): number {
  return openDialogCount;
}

export function useDialogDismiss(open: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    acquireBodyScrollLock();
    const handler = () => closeRef.current();
    if (escapeStack.length === 0 && typeof window !== 'undefined') {
      window.addEventListener('keydown', handleGlobalEscape);
    }
    escapeStack.push(handler);
    return () => {
      const idx = escapeStack.lastIndexOf(handler);
      if (idx >= 0) escapeStack.splice(idx, 1);
      if (escapeStack.length === 0 && typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleGlobalEscape);
      }
      releaseBodyScrollLock();
    };
  }, [open]);
}
