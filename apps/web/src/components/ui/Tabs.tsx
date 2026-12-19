// Semantic segmented tab bar primitive with clear hover and disabled contrast states.
import type { ReactNode } from 'react';

export interface TabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  items: readonly TabOption<T>[];
  activeId: T;
  onChange: (id: T) => void;
  variant?: 'underline' | 'pill';
}

export function Tabs<T extends string>({
  items,
  activeId,
  onChange,
  variant = 'underline',
}: TabsProps<T>) {
  return (
    <div
      className={
        variant === 'underline'
          ? 'flex items-center gap-1 border-b border-border-subtle overflow-x-auto max-w-full min-w-0'
          : 'inline-flex items-center gap-1 p-1 bg-muted rounded-xl overflow-x-auto max-w-full min-w-0'
      }
      role="tablist"
    >
      {items.map((item) => {
        const active = item.id === activeId;
        const style =
          variant === 'underline'
            ? active
              ? 'border-b-2 border-primary text-primary font-semibold'
              : 'border-b-2 border-transparent text-text-secondary hover:bg-hover/60 hover:text-text-primary'
            : active
              ? 'bg-surface text-text-primary shadow-sm rounded-lg font-semibold'
              : 'text-text-secondary hover:bg-hover hover:text-text-primary rounded-lg';
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            disabled={item.disabled}
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 text-sm whitespace-nowrap transition-colors cursor-pointer disabled:text-disabled-text disabled:bg-transparent disabled:cursor-not-allowed ${style}`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span className="text-xs px-1.5 rounded-full bg-muted text-text-muted">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
