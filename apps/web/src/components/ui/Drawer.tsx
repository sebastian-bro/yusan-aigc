// Right slide-over drawer primitive with Escape close, backdrop dismiss, and scroll lock.
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialogDismiss } from './dialog-hooks';

export interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({ open, title, subtitle, onClose, footer, children }: DrawerProps) {
  useDialogDismiss(open, onClose);
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end ys-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-md bg-surface border-l border-border-subtle h-full flex flex-col shadow-card">
        <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-border-subtle">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-text-primary truncate">{title}</h2>
            {subtitle && <p className="text-xs text-text-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭抽屉"
            className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-text-muted hover:bg-hover hover:text-text-primary cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-t border-border-subtle bg-canvas/60">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
