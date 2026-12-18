// Semantic surface card container with optional header, description, and action slot.
import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  padded?: boolean;
}

export function Card({
  title,
  subtitle,
  action,
  padded = true,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <section
      className={`bg-surface border border-border-subtle rounded-2xl shadow-card ${className}`}
      {...rest}
    >
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-border-subtle">
          <div className="min-w-0">
            {title && <h3 className="text-sm font-semibold text-text-primary truncate">{title}</h3>}
            {subtitle && <p className="text-xs text-text-muted mt-0.5 truncate">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      <div className={padded ? 'p-5' : ''}>{children}</div>
    </section>
  );
}
