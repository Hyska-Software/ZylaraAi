import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { COMPOSER_TOOL_ACTIVE_CLASS, COMPOSER_TOOL_CLASS, COMPOSER_TOOL_ICON_CLASS } from './composerStyles';

export interface ToolsToggleProps {
  icon: LucideIcon;
  label: string;
  active: boolean;
  onToggle: () => void;
  className?: string;
}

/** Icon-only on/off tool toggle used in the chat composer toolbar (DESIGN §7). */
export function ToolsToggle({ icon: Icon, label, active, onToggle, className }: ToolsToggleProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={onToggle}
      className={cn(
        COMPOSER_TOOL_CLASS,
        COMPOSER_TOOL_ICON_CLASS,
        active && COMPOSER_TOOL_ACTIVE_CLASS,
        className,
      )}
    >
      <Icon className="size-4" strokeWidth={1.75} aria-hidden />
    </button>
  );
}
