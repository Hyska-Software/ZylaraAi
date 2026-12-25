/**
 * Icons for the settings tabs. Presentation-only mapping kept next to the
 * settings components so both `SettingsDialog` and the command palette use the
 * same icon per tab (ids/labels live in `lib/settingsTabs`).
 */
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
  Wallet,
  Wand2,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { BuiltinSettingsTabId } from '@/lib/settingsTabs';

export type SettingsTabIconMap = Record<BuiltinSettingsTabId, LucideIcon>;

export const SETTINGS_TAB_ICONS: SettingsTabIconMap = {
  general: Settings2,
  themes: Palette,
  design: Wand2,
  terminal: SquareTerminal,
  editor: FileCode2,
  providers: KeyRound,
  'zylara-ai': Wallet,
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
