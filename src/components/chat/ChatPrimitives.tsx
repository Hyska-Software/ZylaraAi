import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

import { useReduceMotion } from '@/components/layout/hooks';
import { Spinner } from '@/components/ui';
import { cn } from '@/lib/utils';
import {
  CHAT_ACTION_DOCK_CLASS,
  CHAT_DIVIDER_CAPSULE_CLASS,
  CHAT_DIVIDER_LINE_CLASS,
  CHAT_TILE_SIZE,
  CHAT_TILE_TONE,
  type ChatTileSize,
  type ChatTone,
} from './chatStyles';

export interface ChatIconTileProps {
  children: ReactNode;
  tone?: ChatTone;
  size?: ChatTileSize;
  className?: string;
  /** Set to false when the tile holds meaningful media (e.g. a connected app logo). */
  decorative?: boolean;
}

/**
 * Tonal icon tile shared by chat surfaces (thinking capsules, tool rows,
 * dividers, alerts, source rows). Decorative by default so the surrounding
 * control carries the accessible name.
 */
export function ChatIconTile({
  children,
  tone = 'neutral',
  size = 'sm',
  className,
  decorative = true,
}: ChatIconTileProps) {
  return (
    <span
      aria-hidden={decorative ? true : undefined}
      className={cn(
        'flex shrink-0 items-center justify-center',
        CHAT_TILE_SIZE[size],
        CHAT_TILE_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Clesson-style three-dot live indicator; purely decorative. */
export function TypingDots({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center gap-1', className)}>
      <span className="ui-chat-typing-dot rounded-full" />
      <span className="ui-chat-typing-dot rounded-full" />
      <span className="ui-chat-typing-dot rounded-full" />
    </span>
  );
}

export interface ChatActionDockProps {
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
}

/**
 * Compact glass action dock under user and assistant messages. It stays out of
 * the reading flow at rest and surfaces smoothly on message hover or keyboard
 * focus-within; coarse pointers keep it visible through `[data-chat-action-dock]`.
 */
export function ChatActionDock({ children, align = 'start', className }: ChatActionDockProps) {
  const reduceMotion = useReduceMotion();
  return (
    <div
      data-chat-action-dock
      className={cn(
        CHAT_ACTION_DOCK_CLASS,
        'mt-1.5 opacity-0 transition-[opacity,transform] duration-200 ease-out-soft focus-within:opacity-100 group-hover/message:opacity-100',
        !reduceMotion &&
          'translate-y-1 focus-within:translate-y-0 group-hover/message:translate-y-0',
        align === 'end' ? 'self-end' : 'self-start',
        className,
      )}
    >
      {children}
    </div>
  );
}

export interface TranscriptDividerProps {
  icon: LucideIcon;
  /** Visible text content of the capsule. */
  children: ReactNode;
  ariaLabel: string;
  title?: string;
  tone?: ChatTone;
  /** Replaces the icon with a decorative spinner (live compaction, round). */
  busy?: boolean;
  role?: 'separator' | 'status';
  ariaLive?: 'polite' | 'off';
  ariaBusy?: boolean;
  /** `block` is the taller capsule used by compaction summaries. */
  variant?: 'line' | 'block';
  /** Tonal icon tile size; `block` capsules read better with `sm`/`md`. */
  tileSize?: ChatTileSize;
  className?: string;
  capsuleClassName?: string;
}

/**
 * Shared Clesson event divider: fading hairlines framing a glass capsule with a
 * tonal icon tile. Keeps the accessible role/label on the outer element so the
 * visible copy and the ARIA summary stay in sync.
 */
export function TranscriptDivider({
  icon: Icon,
  children,
  ariaLabel,
  title,
  tone = 'neutral',
  busy = false,
  role = 'separator',
  ariaLive,
  ariaBusy,
  variant = 'line',
  tileSize = 'xs',
  className,
  capsuleClassName,
}: TranscriptDividerProps) {
  const tileTone: ChatTone = busy && tone === 'neutral' ? 'accent' : tone;
  return (
    <div
      role={role}
      aria-label={ariaLabel}
      title={title}
      aria-live={ariaLive}
      aria-busy={ariaBusy}
      className={cn(
        'flex min-w-0 items-center gap-3',
        variant === 'block' ? 'my-4' : 'my-3',
        className,
      )}
    >
      <span aria-hidden className={CHAT_DIVIDER_LINE_CLASS} />
      <div
        data-tone={tone}
        className={cn(
          CHAT_DIVIDER_CAPSULE_CLASS,
          variant === 'block' ? 'px-3 py-2' : 'px-2.5 py-1',
          capsuleClassName,
        )}
      >
        {busy ? (
          <ChatIconTile tone={tileTone} size={tileSize}>
            <Spinner size="xs" />
          </ChatIconTile>
        ) : (
          <ChatIconTile tone={tileTone} size={tileSize}>
            <Icon aria-hidden className={cn(tileSize === 'xs' ? 'size-3' : 'size-3.5')} strokeWidth={1.9} />
          </ChatIconTile>
        )}
        <div className="min-w-0">{children}</div>
      </div>
      <span aria-hidden className={CHAT_DIVIDER_LINE_CLASS} />
    </div>
  );
}
