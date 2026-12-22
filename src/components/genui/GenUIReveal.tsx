import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { propBool, propString, type GenUIValue } from '@/lib/genui';

export interface GenUIRevealProps {
  props?: Record<string, GenUIValue>;
  children?: ReactNode;
}

/**
 * Seção recolhível da UI generativa.
 *
 * Usa `<details>/<summary>` nativo de propósito: teclado, leitor de tela e
 * "encontrar no texto" funcionam sem JavaScript. O chevron e o corpo são
 * animados em CSS e respeitam `prefers-reduced-motion`/`html.reduce-motion`.
 */
export function GenUIReveal({ props, children }: GenUIRevealProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title') || t('reveal.defaultTitle');
  const open = propBool(props, 'open');

  return (
    <details
      open={open || undefined}
      className="genui-reveal-frame genui-reveal overflow-hidden"
    >
      <summary
        className={
          'genui-reveal-summary flex min-h-9 cursor-pointer select-none list-none items-center gap-2 px-3.5 py-2 ' +
          'text-[13px] font-semibold tracking-tight text-foreground ' +
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset ' +
          'focus-visible:ring-accent/40 [&::-webkit-details-marker]:hidden'
        }
      >
        <ChevronRight
          aria-hidden
          className="genui-reveal-chevron size-4 shrink-0 text-foreground-subtle"
          strokeWidth={1.9}
        />
        <span className="min-w-0 flex-1 truncate">{title}</span>
      </summary>
      {children ? (
        <div className="genui-reveal-body flex flex-col gap-3 border-t border-border/70 px-3.5 py-3">
          {children}
        </div>
      ) : null}
    </details>
  );
}
