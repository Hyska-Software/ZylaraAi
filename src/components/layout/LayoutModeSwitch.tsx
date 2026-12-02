import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  IconButton,
  type IconButtonSize,
} from '@/components/ui';
import { LAYOUT_MODES } from '@/lib/layoutModes';
import { useUiStore } from '@/lib/store';
import { cn } from '@/lib/utils';

export interface LayoutModeSwitchProps {
  className?: string;
  /** Button height; sidebar rows are 36px in Chat/Code and 32px in Agents. */
  size?: IconButtonSize;
  /** Called after switching so a compact drawer can dismiss itself. */
  onSelect?: () => void;
  /** Set false when a host Tooltip already names the trigger (avoids a native double tooltip). */
  showTitle?: boolean;
}

/**
 * Layout selector for the sidebar footer: the trigger shows only the current
 * layout's icon and opens a plain list where each enabled layout appears with
 * its icon and translated name. The choice is persisted with the rest of the UI
 * state. With a single enabled layout there is nothing to switch, so the
 * control disappears.
 */
export function LayoutModeSwitch({
  className,
  size = 'md',
  onSelect,
  showTitle = true,
}: LayoutModeSwitchProps) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const layoutMode = useUiStore((state) => state.layoutMode);
  const enabledLayouts = useUiStore((state) => state.enabledLayouts);
  const setLayoutMode = useUiStore((state) => state.setLayoutMode);

  const visibleModes = LAYOUT_MODES.filter((mode) => enabledLayouts[mode.value]);
  if (visibleModes.length <= 1) return null;

  const current = LAYOUT_MODES.find((mode) => mode.value === layoutMode) ?? visibleModes[0];
  const CurrentIcon = current.icon;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <IconButton
          label={t('layouts.groupAria')}
          title={showTitle ? t(current.titleKey) : undefined}
          size={size}
          variant="ghost"
          className={cn('shrink-0', className)}
        >
          <CurrentIcon aria-hidden className="size-4" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" aria-label={t('layouts.menuLabel')}>
        {visibleModes.map(({ value, labelKey, titleKey, icon: Icon }) => {
          const active = layoutMode === value;
          return (
            <button
              key={value}
              type="button"
              role="menuitem"
              aria-label={t(labelKey)}
              title={t(titleKey)}
              aria-current={active ? 'true' : undefined}
              onClick={() => {
                setLayoutMode(value);
                setOpen(false);
                onSelect?.();
              }}
              className={cn(
                'relative flex w-full cursor-default select-none items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] outline-none',
                'transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none',
                '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-foreground-subtle',
                active && 'bg-accent-soft text-accent [&_svg]:text-accent',
              )}
            >
              <Icon aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t(labelKey)}</span>
            </button>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
