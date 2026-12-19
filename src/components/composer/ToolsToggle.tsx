import type { LucideIcon } from 'lucide-react';
import { IconButton } from '@/components/ui';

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
    <IconButton
      label={label}
      title={label}
      size="sm"
      active={active}
      aria-pressed={active}
      onClick={onToggle}
      className={className}
    >
      <Icon className="size-4" aria-hidden />
    </IconButton>
  );
}
