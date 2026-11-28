/**
 * Global actions of the app chrome (DESIGN §5): plugin title-bar actions. They
 * sit at the end of every layout's chrome row, immediately before the reserved
 * window-controls corner. The update pill lives in the sidebar chrome row.
 */
import { PluginSlot } from '@/components/plugins/PluginHosts';
import { cn } from '@/lib/utils';

export interface GlobalActionsProps {
  className?: string;
}

export function GlobalActions({ className }: GlobalActionsProps) {
  return (
    <div
      /* `empty:hidden`: without plugin title-bar actions the wrapper must leave
         the row entirely — an empty flex child would still add the row's `gap`
         after the layout's own controls. */
      className={cn(
        'no-drag flex min-w-0 shrink items-center justify-end gap-2 empty:hidden',
        className,
      )}
      data-chrome-actions
    >
      <PluginSlot slot="titlebar.actions" className="max-w-[28vw] justify-end" compact />
    </div>
  );
}
