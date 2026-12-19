// Semantic action button primitive with WCAG-AA hover and disabled contrast across Light and Dark themes.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-fg hover:bg-primary-hover shadow-sm',
  secondary: 'bg-muted text-text-primary hover:bg-hover',
  outline: 'bg-surface border border-border-strong text-text-primary hover:bg-hover hover:border-text-muted',
  ghost: 'bg-transparent text-text-secondary hover:bg-hover hover:text-text-primary',
  danger: 'bg-danger text-danger-fg hover:bg-danger-hover shadow-sm',
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-[11px] gap-1 rounded-lg',
  sm: 'h-8 px-3 text-xs gap-1.5 rounded-lg',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-base gap-2 rounded-xl font-semibold',
};

const ICON_ONLY_SIZE_CLASS: Record<ButtonSize, string> = {
  xs: 'h-7 w-7 p-0 rounded-lg',
  sm: 'h-8 w-8 p-0 rounded-xl',
  md: 'h-10 w-10 p-0 rounded-xl',
  lg: 'h-11 w-11 p-0 rounded-xl',
};

const DISABLED_CLASS =
  'disabled:bg-disabled-bg disabled:text-disabled-text disabled:border-disabled-border disabled:shadow-none disabled:cursor-not-allowed';

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const isIconOnly = children === undefined || children === null || children === false || children === '';
  const sizeCls = isIconOnly ? ICON_ONLY_SIZE_CLASS[size] : SIZE_CLASS[size];
  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${DISABLED_CLASS} ${VARIANT_CLASS[variant]} ${sizeCls} ${className}`}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" /> : icon}
      {children}
    </button>
  );
}
