import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/utils';
import { Spinner } from './spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'subtle' | 'danger' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'icon' | 'icon-sm';

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'ui-btn-primary text-accent-foreground font-semibold',
  secondary:
    'ui-btn-motion bg-surface-hover text-foreground ring-1 ring-inset ring-border hover:bg-surface-active hover:ring-accent/45 active:bg-surface-active',
  ghost:
    'ui-btn-motion text-foreground-muted hover:bg-accent-soft hover:text-accent active:bg-accent-soft active:text-accent',
  subtle:
    'ui-btn-motion bg-accent-soft text-accent ring-1 ring-inset ring-accent/20 hover:bg-accent-soft/80 active:bg-accent-soft/70',
  danger:
    'ui-btn-motion bg-danger/10 text-danger font-semibold ring-1 ring-inset ring-danger/30 hover:bg-danger/15 active:bg-danger/20',
  outline:
    'ui-btn-motion bg-transparent text-foreground ring-1 ring-inset ring-border hover:bg-surface-hover hover:ring-accent/45 active:bg-surface-active',
};

export const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-[13px]',
  md: 'h-9 gap-2 rounded-xl px-3.5 text-sm',
  icon: 'size-9 rounded-xl p-0',
  'icon-sm': 'size-8 rounded-lg p-0',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner and marks the button as busy. */
  loading?: boolean;
  /** Renders the child element instead of a `<button>` (Radix Slot). */
  asChild?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const buttonBaseClasses =
  'relative inline-flex shrink-0 select-none items-center justify-center font-medium tracking-tight ' +
  'transition-[color,background-color,opacity,box-shadow,transform] duration-150 ease-out-soft ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background ' +
  'disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress ' +
  '[&_svg]:pointer-events-none [&_svg]:shrink-0 motion-reduce:transition-none';

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    className,
    variant = 'secondary',
    size = 'md',
    loading = false,
    asChild = false,
    leftIcon,
    rightIcon,
    disabled,
    children,
    type,
    ...props
  },
  ref,
) {
  const classes = cn(buttonBaseClasses, buttonVariants[variant], buttonSizes[size], className);
  const content = (
    <>
      {loading ? <Spinner size={size === 'sm' || size === 'icon-sm' ? 'xs' : 'sm'} /> : leftIcon}
      {children}
      {rightIcon}
    </>
  );

  if (asChild) {
    return (
      <Slot ref={ref} className={classes} aria-busy={loading || undefined} {...props}>
        {children}
      </Slot>
    );
  }

  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {content}
    </button>
  );
});
