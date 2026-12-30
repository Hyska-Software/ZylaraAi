/**
 * Icons for the settings tabs. Presentation-only mapping kept next to the
 * settings components so both `SettingsDialog` and the command palette use the
 * same icon per tab (ids/labels live in `lib/settingsTabs`).
 */
import { createElement, type ComponentType } from 'react';
import {
  ArrowUpCircle,
  Bot,
  Database,
  FileCode2,
  FlaskConical,
  Info,
  KeyRound,
  Mic,
  Palette,
  Plug,
  PlugZap,
  ScrollText,
  Server,
  Settings2,
  Sparkles,
  SquareTerminal,
  Wand2,
  Wrench,
  type LucideProps,
} from 'lucide-react';
import { BrandMark } from '@/components/chat/BrandMark';
import type { BuiltinSettingsTabId } from '@/lib/settingsTabs';

/** Props the settings rail and the command palette hand to a tab icon. */
export type SettingsTabIconProps = Pick<
  LucideProps,
  'className' | 'strokeWidth' | 'aria-hidden'
>;

/** A Lucide icon or a bundled brand mark. */
export type SettingsTabIcon = ComponentType<SettingsTabIconProps>;

/** ZylaraAI is the app's own provider, so its tab wears the app logo. */
function ZylaraTabIcon({ className }: SettingsTabIconProps) {
  return createElement(BrandMark, { size: 16, className });
}

export type SettingsTabIconMap = Record<BuiltinSettingsTabId, SettingsTabIcon>;

export const SETTINGS_TAB_ICONS: SettingsTabIconMap = {
  general: Settings2,
  themes: Palette,
  design: Wand2,
  terminal: SquareTerminal,
  editor: FileCode2,
  providers: KeyRound,
  'zylara-ai': ZylaraTabIcon,
  apps: PlugZap,
  model: Sparkles,
  voice: Mic,
  instructions: ScrollText,
  tools: Wrench,
  mcp: Server,
  plugins: Plug,
  agents: Bot,
  data: Database,
  updates: ArrowUpCircle,
  experimental: FlaskConical,
  about: Info,
};
