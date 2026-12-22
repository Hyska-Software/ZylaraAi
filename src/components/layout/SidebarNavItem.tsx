/** Sidebar navigation row shared by the three layouts. */
import { pluginIcon } from '@/lib/plugins/icons';
import { pluginLabel } from '@/lib/plugins/registry';
import { useStyleRecipe } from '@/lib/plugins/ui/recipe';
import type { NavEntry, PluginComponent } from '@/lib/plugins/ui/types';
import { cn } from '@/lib/utils';

import { ComponentSlot } from '@/components/plugins/ui/Slot';
import { SIDEBAR_NAV_ICON_CLASS } from './sidebarStyles';

export interface NavItemHostProps {
  icon: string;
  label: string;
  ariaLabel?: string | null;
  active: boolean;
  badge?: string | null;
  onSelect: () => void;
}

export function NavItemHost({ icon, label, ariaLabel, active, badge, onSelect }: NavItemHostProps) {
  const Icon = pluginIcon(icon);
  const recipe = useStyleRecipe('sidebar.nav.item', 'rounded-2xl');
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={ariaLabel ?? label}
      aria-current={active ? 'page' : undefined}
      data-variant={recipe.variantId ?? undefined}
      className={cn(
        'ui-sidebar-row relative flex h-9 w-full min-w-0 shrink-0 items-center gap-2.5 rounded-2xl px-2.5 text-left text-[13px] font-medium',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        'disabled:pointer-events-none disabled:opacity-50',
        recipe.className,
        active
          ? 'ui-nav-active'
          : 'text-foreground-muted hover:bg-surface-hover hover:text-foreground',
      )}
    >
      <Icon aria-hidden className={SIDEBAR_NAV_ICON_CLASS} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge ? (
        <span className="ml-auto shrink-0 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium leading-3 text-accent">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

export function navItemLabel(entry: NavEntry): string {
  if (entry.plugin) return pluginLabel(entry.plugin, entry.titleKey, entry.title);
  return entry.title;
}

export function SidebarNavItem({
  entry,
  active,
  onSelect,
}: {
  entry: NavEntry;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <ComponentSlot
      name="sidebar.nav.item"
      fallback={NavItemHost as unknown as PluginComponent}
      props={{
        icon: entry.icon,
        label: navItemLabel(entry),
        ariaLabel: entry.ariaLabel ?? null,
        active,
        badge: entry.badge,
        onSelect,
      }}
    />
  );
}
