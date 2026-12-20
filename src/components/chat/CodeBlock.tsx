import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Code2, Copy } from 'lucide-react';
import { Highlight } from 'prism-react-renderer';
import { prism, SYNTAX_THEME, normalizeLanguage } from '@/lib/highlight';
import { cn, copyText } from '@/lib/utils';
import { toast } from 'sonner';
import { useReduceMotion } from '@/components/layout/hooks';
import { ChatIconTile } from './ChatPrimitives';
import { chatInteraction } from './interactionMotion';

// Markdown.tsx keeps importing `normalizeLanguage` from here; the language
// aliases and the Prism theme now live in `@/lib/highlight` (shared with the
// artifacts/genui code blocks).
export { normalizeLanguage };

export interface CodeBlockProps {
  code: string;
  /** Prism language (normalized). */
  language?: string;
  /** Label shown in the header (fence info string as written). */
  label?: string;
  className?: string;
}

/** Fenced code block with a language header and a copy action. */
export function CodeBlock({ code, language = 'text', label, className }: CodeBlockProps) {
  const { t } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const handleCopy = async () => {
    const ok = await copyText(code);
    if (!ok) {
      toast.error(t('code.copyFailed'));
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className={cn('ui-chat-code-card my-3 overflow-hidden rounded-2xl', className)}>
      <div className="flex items-center gap-2 border-b border-border/70 px-3 py-2">
        <ChatIconTile size="xs" tone="neutral">
          <Code2 aria-hidden className="size-3" strokeWidth={1.9} />
        </ChatIconTile>
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-foreground-subtle">
          {label || language || 'text'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? t('code.copiedAria') : t('code.copyAria')}
          className={cn(
            'ui-chat-source-chip flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium text-foreground-muted',
            'hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
            chatInteraction(reduceMotion, '', { press: true }),
          )}
        >
          {copied ? (
            <Check className={cn('size-3.5 text-success', !reduceMotion && 'animate-scale-in')} />
          ) : (
            <Copy className="size-3.5" />
          )}
          <span>{copied ? t('code.copied') : t('code.copy')}</span>
        </button>
      </div>
      <Highlight prism={prism} theme={SYNTAX_THEME} language={normalizeLanguage(language)} code={code}>
        {({ className: highlightClassName, tokens, getLineProps, getTokenProps }) => (
          <pre
            className={cn(
              'max-h-[440px] overflow-auto py-2 font-mono text-[12.5px] leading-6',
              highlightClassName,
            )}
          >
            {tokens.map((line, lineIndex) => {
              const lineProps = getLineProps({ line });
              return (
                <div
                  key={lineIndex}
                  {...lineProps}
                  className={cn(
                    lineProps.className,
                    'flex min-h-6 min-w-max transition-colors duration-150 hover:bg-surface-hover/35',
                  )}
                >
                  <span
                    aria-hidden
                    className="w-10 shrink-0 select-none pr-3 text-right text-[11px] leading-6 tabular-nums text-foreground-subtle/70"
                  >
                    {lineIndex + 1}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre pr-4">
                    {line.map((token, tokenIndex) => (
                      <span key={tokenIndex} {...getTokenProps({ token })} />
                    ))}
                  </span>
                </div>
              );
            })}
          </pre>
        )}
      </Highlight>
    </div>
  );
}
