import * as React from 'react';
import { cn } from '@/lib/utils';
import { Spinner } from './spinner';
import { buttonBaseClasses, buttonVariants, type ButtonVariant } from './button';

export type IconButtonSize = 'sm' | 'md' | 'lg';

const SIZES: Record<IconButtonSize, string> = {
  sm: 'size-8 rounded-lg',
  md: 'size-9 rounded-xl',
  lg: 'size-10 rounded-2xl',
};

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Required accessible name. */
  label: string;
  variant?: ButtonVariant;
  size?: IconButtonSize;
  active?: boolean;
  loading?: boolean;
  tooltip?: boolean;
}

/** Square button whose only content is an icon. `label` is mandatory (aria-label). */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'ghost', size = 'md', active = false, loading = false, className, disabled, children, type, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={props.title}
      aria-pressed={active || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        buttonBaseClasses,
        buttonVariants[variant],
        SIZES[size],
        active &&
          'bg-accent-soft text-accent shadow-glow-sm ring-1 ring-inset ring-accent/25 hover:bg-accent-soft hover:text-accent active:bg-accent-soft active:text-accent',
        className,
      )}
      {...props}
    >
      {loading ? <Spinner size="sm" /> : children}
    </button>
  );
});
