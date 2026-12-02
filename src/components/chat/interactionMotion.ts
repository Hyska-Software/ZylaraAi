import { cn } from '@/lib/utils';

/**
 * Hover/press feedback shared by chat surfaces (DESIGN §11). Kept in one place
 * so the classes stay literal for the Tailwind scanner and so reduced motion
 * removes *all* transforms, not just their animation speed.
 */
const HOVER_LIFT =
  'transition-[background-color,color,transform] duration-150 ease-[var(--ease-out-soft)] hover:-translate-y-px active:translate-y-0';
const PRESS = 'active:scale-[0.98]';

export interface ChatInteractionOptions {
  /** Classes the caller already owns (colors, focus ring, etc.). */
  base?: string;
  /** Add a small press squash for buttons. */
  press?: boolean;
}

/**
 * Returns the interaction classes only when the user (app setting or OS) has
 * not asked for reduced motion. Color hover states stay in `base`, so elements
 * keep their feedback even when movement is disabled.
 */
export function chatInteraction(
  reduceMotion: boolean,
  base = '',
  options: ChatInteractionOptions = {},
): string {
  if (reduceMotion) return cn(base);
  return cn(base, HOVER_LIFT, options.press && PRESS);
}
