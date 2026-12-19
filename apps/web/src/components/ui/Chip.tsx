// Clickable ordering menu chip primitive with accessible hover and disabled contrast tokens.
import type { ReactNode } from 'react';

export interface ChipProps {
  selected?: boolean;
  badge?: string | null;
  onClick?: () => void;
  disabled?: boolean;
  icon?: ReactNode;
  children: ReactNode;
}

const DISABLED_CLASS =
  'disabled:bg-disabled-bg disabled:text-disabled-text disabled:border-disabled-border disabled:shadow-none disabled:cursor-not-allowed';

export function Chip({
  selected = false,
  badge,
  onClick,
  disabled = false,
  icon,
  children,
}: ChipProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-medium border whitespace-nowrap transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${DISABLED_CLASS} ${
        selected
          ? 'bg-primary text-primary-fg border-primary hover:bg-primary-hover shadow-sm'
          : 'bg-muted/70 text-text-secondary border-border-subtle hover:bg-hover hover:border-border-strong hover:text-text-primary'
      }`}
    >
      {icon}
      <span>{children}</span>
      {badge && (
        <span
          className={`text-[10px] px-1.5 py-0.2 rounded-full ${
            selected ? 'bg-primary-fg/20 text-primary-fg' : 'bg-primary-soft text-primary'
          }`}
        >
          {badge}
        </span>
      )}
    </button>
  );
}
