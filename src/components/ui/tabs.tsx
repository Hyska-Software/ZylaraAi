import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils';
import { useSlidingIndicator } from './sliding-indicator';

type TabsDirection = 'none' | 'left' | 'right';
type TabsOrientation = 'horizontal' | 'vertical';

interface TabsMotionContextValue {
  activeValue: string | undefined;
  direction: TabsDirection;
  orientation: TabsOrientation;
  registerTrigger: (value: string, node: HTMLElement | null) => void;
  unregisterTrigger: (value: string) => void;
}

const TabsMotionContext = React.createContext<TabsMotionContextValue | null>(null);

type TabsRootProps = React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root>;

/**
 * Tabs root with direction-aware motion: trigger order is tracked so the
 * content panel enters from the side of the tab that was activated, like the
 * Clesson UI tabs. Radix keeps owning keyboard/ARIA semantics.
 */
export const Tabs = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Root>,
  TabsRootProps
>(function Tabs(
  { value, defaultValue, onValueChange, orientation = 'horizontal', children, ...props },
  ref,
) {
  const isControlled = value !== undefined;
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue ?? '');
  const activeValue = isControlled ? value : uncontrolledValue;
  const activeRef = React.useRef(activeValue);
  const triggersRef = React.useRef(new Map<string, HTMLElement>());
  const [direction, setDirection] = React.useState<TabsDirection>('none');

  const computeDirection = React.useCallback((next: string, previous: string | undefined) => {
    if (!previous || previous === next) return 'none';
    const ordered = Array.from(triggersRef.current.entries())
      .map(([triggerValue, node]) => ({ triggerValue, node }))
      .sort((a, b) => {
        if (a.node === b.node) return 0;
        const position = a.node.compareDocumentPosition(b.node);
        if (position & 4) return -1; // DOCUMENT_POSITION_FOLLOWING
        if (position & 2) return 1; // DOCUMENT_POSITION_PRECEDING
        return 0;
      });
    const previousIndex = ordered.findIndex((entry) => entry.triggerValue === previous);
    const nextIndex = ordered.findIndex((entry) => entry.triggerValue === next);
    if (previousIndex < 0 || nextIndex < 0 || previousIndex === nextIndex) return 'none';
    return nextIndex > previousIndex ? 'right' : 'left';
  }, []);

  const handleValueChange = React.useCallback(
    (next: string) => {
      const previous = activeRef.current;
      const nextDirection = computeDirection(next, previous);
      if (nextDirection !== 'none') setDirection(nextDirection);
      if (!isControlled) {
        activeRef.current = next;
        setUncontrolledValue(next);
      }
      onValueChange?.(next);
    },
    [computeDirection, isControlled, onValueChange],
  );

  // Controlled updates can arrive without going through the trigger handler
  // (shortcuts, palette, dialogs opening on a specific tab).
  React.useEffect(() => {
    if (!isControlled) return;
    const next = value ?? '';
    if (activeRef.current === next) return;
    const nextDirection = computeDirection(next, activeRef.current);
    if (nextDirection !== 'none') setDirection(nextDirection);
    activeRef.current = next;
  }, [computeDirection, isControlled, value]);

  const registerTrigger = React.useCallback((triggerValue: string, node: HTMLElement | null) => {
    if (node) triggersRef.current.set(triggerValue, node);
    else triggersRef.current.delete(triggerValue);
  }, []);
  const unregisterTrigger = React.useCallback((triggerValue: string) => {
    triggersRef.current.delete(triggerValue);
  }, []);

  const contextValue = React.useMemo<TabsMotionContextValue>(
    () => ({ activeValue, direction, orientation, registerTrigger, unregisterTrigger }),
    [activeValue, direction, orientation, registerTrigger, unregisterTrigger],
  );

  return (
    <TabsMotionContext.Provider value={contextValue}>
      <TabsPrimitive.Root
        ref={ref}
        {...props}
        orientation={orientation}
        {...(isControlled ? { value } : { defaultValue })}
        onValueChange={handleValueChange}
      >
        {children}
      </TabsPrimitive.Root>
    </TabsMotionContext.Provider>
  );
});

export interface TabsListProps extends React.ComponentPropsWithoutRef<typeof TabsPrimitive.List> {
  variant?: 'default' | 'sidebar' | 'rail';
}

export const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(function TabsList(
  { className, variant = 'default', children, ...props },
  ref,
) {
  const context = React.useContext(TabsMotionContext);
  const listRef = React.useRef<HTMLDivElement>(null);
  const setListRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      listRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLDivElement | null>).current = node;
    },
    [ref],
  );
  const indicator = useSlidingIndicator(
    listRef,
    '[role="tab"][data-state="active"]',
    context?.activeValue ?? null,
  );

  return (
    <TabsPrimitive.List
      ref={setListRef}
      data-tabs-variant={variant}
      data-orientation={context?.orientation ?? 'horizontal'}
      className={cn(
        variant === 'default' &&
          'ui-tabs-list relative inline-flex h-10 items-center gap-0 rounded-2xl bg-surface-hover/64 bg-linear-to-b from-foreground/5 to-transparent p-1 ring-1 ring-inset ring-border/80',
        variant === 'sidebar' && 'flex flex-col items-stretch gap-0.5',
        variant === 'rail' && 'flex flex-col items-center gap-1',
        className,
      )}
      {...props}
    >
      {variant === 'default' ? (
        <span
          aria-hidden="true"
          data-tabs-indicator=""
          data-ready={indicator.ready ? 'true' : 'false'}
          className="ui-tabs-indicator"
          style={
            indicator.placed
              ? {
                  width: indicator.width,
                  height: indicator.height,
                  transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
                  borderRadius: indicator.radius || undefined,
                  opacity: 1,
                }
              : { opacity: 0 }
          }
        />
      ) : null}
      {children}
    </TabsPrimitive.List>
  );
});

export interface TabsTriggerProps extends React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> {
  variant?: 'pill' | 'underline' | 'sidebar' | 'rail';
}

export const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(function TabsTrigger(
  { className, variant = 'pill', children, ...props },
  ref,
) {
  const context = React.useContext(TabsMotionContext);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const setTriggerRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.MutableRefObject<HTMLButtonElement | null>).current = node;
    },
    [ref],
  );

  const registerTrigger = context?.registerTrigger;
  const unregisterTrigger = context?.unregisterTrigger;
  const triggerValue = props.value;
  const sidebarActive = variant === 'sidebar' && context?.activeValue === triggerValue;
  React.useEffect(() => {
    if (!registerTrigger || !unregisterTrigger || !triggerValue) return undefined;
    registerTrigger(triggerValue, triggerRef.current);
    return () => unregisterTrigger(triggerValue);
  }, [registerTrigger, unregisterTrigger, triggerValue]);

  return (
    <TabsPrimitive.Trigger
      ref={setTriggerRef}
      data-tab-variant={variant}
      className={cn(
        'ui-tab-trigger inline-flex select-none items-center gap-2 whitespace-nowrap text-[13px] font-medium',
        'text-foreground-muted hover:text-foreground',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        'disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none',
        '[&_svg]:size-4 [&_svg]:shrink-0',
        variant !== 'sidebar' &&
          variant !== 'rail' &&
          'ui-tab-trigger-animated overflow-hidden transition-colors duration-150',
        variant === 'pill' &&
          'h-8 justify-center rounded-xl px-3 data-[state=active]:text-foreground data-[state=active]:[&_svg]:text-accent',
        variant === 'underline' &&
          'relative h-8 justify-center rounded-none px-2 data-[state=active]:text-foreground data-[state=active]:after:absolute data-[state=active]:after:inset-x-1 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:rounded-full data-[state=active]:after:bg-accent data-[state=active]:after:shadow-[0_0_8px_var(--accent)] data-[state=active]:after:transition-[box-shadow] data-[state=active]:[&_svg]:text-accent',
        variant === 'sidebar' &&
          'ui-tab-trigger-sidebar ui-nav-item ui-sidebar-row h-9 justify-start gap-2.5 rounded-2xl px-2.5 text-left hover:bg-surface-hover',
        variant === 'rail' &&
          'ui-rail-item size-9 justify-center rounded-xl p-0 hover:bg-accent-soft hover:text-accent',
        sidebarActive && 'ui-nav-active',
        className,
      )}
      {...props}
    >
      {children}
    </TabsPrimitive.Trigger>
  );
});

export const TabsContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(function TabsContent({ className, ...props }, ref) {
  const context = React.useContext(TabsMotionContext);
  return (
    <TabsPrimitive.Content
      ref={ref}
      data-tab-direction={context?.direction ?? 'none'}
      className={cn(
        'ui-tab-panel outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className,
      )}
      {...props}
    />
  );
});
