import * as React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Shared single-choice dropdown primitive (docs/DESIGN.md §3.1/§3.2).
 *
 * Visual contract: the trigger is the neutral context-trigger capsule
 * (`.ui-btn-capsule`, same surface as `Button` secondary / the Code layout
 * pills) with a trailing ChevronDown that rotates while open; the panel is the
 * raised menu surface (`surface-raised`, inset hairline, `shadow-popover`) and
 * every option reuses `.ui-menu-item` with a leading accent `Check` for the
 * selected value.
 *
 * Radix `Select.Item` rejects empty-string values, so this wrapper maps `''`
 * to an internal sentinel on the way in and back to `''` on the way out. That
 * keeps the native `<select>` convention (`value=""` for "all"/"none") used
 * across feature code.
 */

const EMPTY_VALUE = '__zylara_select_empty__';

function toInternalValue(value: string): string {
  return value === '' ? EMPTY_VALUE : value;
}

function fromInternalValue(value: string): string {
  return value === EMPTY_VALUE ? '' : value;
}

export interface SelectProps
  extends Omit<
    React.ComponentPropsWithoutRef<typeof SelectPrimitive.Root>,
    'value' | 'defaultValue' | 'onValueChange'
  > {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
}

export function Select({ value, defaultValue, onValueChange, ...props }: SelectProps) {
  return (
    <SelectPrimitive.Root
      {...props}
      value={value === undefined ? undefined : toInternalValue(value)}
      defaultValue={defaultValue === undefined ? undefined : toInternalValue(defaultValue)}
      onValueChange={onValueChange ? (next) => onValueChange(fromInternalValue(next)) : undefined}
    />
  );
}

export type SelectSize = 'sm' | 'md';

const TRIGGER_SIZES: Record<SelectSize, string> = {
  sm: 'h-8 gap-1.5 px-2.5 text-[12px]',
  md: 'h-10 gap-2 px-3 text-sm',
};

const TRIGGER_BASE =
  'ui-btn-capsule group inline-flex w-full min-w-0 select-none items-center justify-between rounded-2xl text-left font-medium tracking-tight text-foreground ' +
  'outline-none transition-[color,background-color,box-shadow,transform] duration-150 ' +
  'focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background ' +
  'disabled:pointer-events-none disabled:opacity-50 aria-invalid:bg-danger-soft aria-invalid:ring-1 aria-invalid:ring-danger/30';

export interface SelectTriggerProps
  extends React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> {
  /** `md` (default) matches the 40px form controls; `sm` is for dense toolbars. */
  size?: SelectSize;
  invalid?: boolean;
  /** Optional leading glyph rendered before the value (provider glyph, avatar…). */
  icon?: React.ReactNode;
}

export const SelectTrigger = React.forwardRef<HTMLButtonElement, SelectTriggerProps>(
  function SelectTrigger({ className, size = 'md', invalid, icon, children, ...props }, ref) {
    return (
      <SelectPrimitive.Trigger
        ref={ref}
        aria-invalid={invalid || undefined}
        className={cn(TRIGGER_BASE, TRIGGER_SIZES[size], className)}
        {...props}
      >
        {icon ? <span className="flex shrink-0 items-center justify-center">{icon}</span> : null}
        <span className="min-w-0 flex-1 truncate text-left">{children}</span>
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 text-foreground-subtle transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          strokeWidth={1.75}
        />
      </SelectPrimitive.Trigger>
    );
  },
);

export interface SelectValueProps
  extends React.ComponentPropsWithoutRef<typeof SelectPrimitive.Value> {
  placeholder?: React.ReactNode;
}

export const SelectValue = React.forwardRef<HTMLSpanElement, SelectValueProps>(
  function SelectValue({ className, placeholder, ...props }, ref) {
    const renderedPlaceholder =
      typeof placeholder === 'string' ? (
        <span className="text-foreground-subtle">{placeholder}</span>
      ) : (
        placeholder
      );
    return (
      <SelectPrimitive.Value
        ref={ref}
        placeholder={renderedPlaceholder}
        className={cn('block min-w-0 truncate', className)}
        {...props}
      />
    );
  },
);

export const SelectGroup = SelectPrimitive.Group;

export const SelectLabel = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(function SelectLabel({ className, ...props }, ref) {
  return (
    <SelectPrimitive.Label
      ref={ref}
      className={cn(
        'px-2 py-1.5 text-[11px] font-medium uppercase tracking-wide text-foreground-subtle',
        className,
      )}
      {...props}
    />
  );
});

export interface SelectContentProps
  extends React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> {}

export const SelectContent = React.forwardRef<HTMLDivElement, SelectContentProps>(
  function SelectContent(
    {
      className,
      children,
      position = 'popper',
      align = 'start',
      sideOffset = 6,
      collisionPadding = 8,
      ...props
    },
    ref,
  ) {
    return (
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          ref={ref}
          position={position}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={collisionPadding}
          className={cn(
            'z-[65] max-h-[min(20rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
            'rounded-2xl bg-surface-raised p-1 text-foreground shadow-popover ring-1 ring-inset ring-border outline-none',
            'data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out motion-reduce:animate-none',
            className,
          )}
          {...props}
        >
          <SelectPrimitive.Viewport className="max-h-[inherit] overflow-y-auto overscroll-contain p-0">
            {children}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    );
  },
);

export interface SelectItemProps
  extends React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> {
  /** Optional leading visual (glyph/avatar) rendered before the label. */
  icon?: React.ReactNode;
}

export const SelectItem = React.forwardRef<HTMLDivElement, SelectItemProps>(function SelectItem(
  { className, children, icon, value, ...props },
  ref,
) {
  return (
    <SelectPrimitive.Item
      ref={ref}
      value={typeof value === 'string' ? toInternalValue(value) : value}
      className={cn(
        'ui-menu-item relative flex w-full cursor-default select-none items-center gap-2 rounded-lg py-1.5 pl-7 pr-2 text-[13px] outline-none',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        className,
      )}
      {...props}
    >
      <span className="absolute left-2 inline-flex items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <Check aria-hidden className="size-3.5 text-accent" strokeWidth={2} />
        </SelectPrimitive.ItemIndicator>
      </span>
      {icon ? <span className="flex shrink-0 items-center justify-center">{icon}</span> : null}
      <SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
        {children}
      </SelectPrimitive.ItemText>
    </SelectPrimitive.Item>
  );
});

export const SelectSeparator = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(function SelectSeparator({ className, ...props }, ref) {
  return (
    <SelectPrimitive.Separator
      ref={ref}
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  );
});
