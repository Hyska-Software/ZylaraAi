import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { propNumber, propString, type GenUIValue } from '@/lib/genui/schema';
import { genUIIcon } from '../icons';
import type { GenUICardRole } from '../genuiVariants';
import { GenUIIconBadge } from './GenUIIconBadge';

export interface GenUINodeProps {
  props?: Record<string, GenUIValue>;
  children?: ReactNode;
}

export interface GenUICardProps extends GenUINodeProps {
  /** Papel visual derivado dos filhos no renderer (`kpi`, `data`, `agent`…). */
  role?: GenUICardRole;
  /** `true` quando há `actions`/`choices` diretamente no card. */
  hasActions?: boolean;
}

/** Superfície Clesson com título/subtítulo/rodapé/ícone opcionais. */
export function GenUICard({ props, children, role = 'default', hasActions = false }: GenUICardProps) {
  const title = propString(props, 'title');
  const subtitle = propString(props, 'subtitle');
  const footer = propString(props, 'footer');
  const icon = propString(props, 'icon');
  const hasIcon = Boolean(genUIIcon(icon));
  const variantRaw = propString(props, 'variant', 'default');
  const variant = variantRaw === 'accent' || variantRaw === 'muted' ? variantRaw : 'default';
  const hasHeader = Boolean(title || subtitle);

  return (
    <section
      data-variant={variant}
      data-genui-role={role}
      data-genui-actions={hasActions ? 'true' : undefined}
      className="genui-card genui-reveal flex min-w-0 flex-col"
    >
      {hasHeader ? (
        <header className="genui-card-header flex items-start justify-between gap-3 border-b border-border/70">
          <div className="min-w-0">
            {title ? (
              <h4 className="text-[13px] font-semibold tracking-tight text-foreground">{title}</h4>
            ) : null}
            {subtitle ? (
              <p className="mt-0.5 text-xs leading-relaxed text-foreground-muted">{subtitle}</p>
            ) : null}
          </div>
          <GenUIIconBadge icon={icon} tone={variant === 'muted' ? 'neutral' : 'accent'} />
        </header>
      ) : hasIcon ? (
        <div className="pointer-events-none absolute right-3 top-3 z-[1]">
          <GenUIIconBadge icon={icon} />
        </div>
      ) : null}
      <div className={cn('genui-card-body flex min-w-0 flex-col gap-3', !hasHeader && hasIcon && 'pr-12')}>
        {children}
      </div>
      {footer ? (
        <footer className="genui-card-footer border-t border-border/70 text-[11px] text-foreground-subtle">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}

const GAPS = {
  none: 'gap-0',
  sm: 'gap-1.5',
  md: 'gap-3',
  lg: 'gap-5',
} as const;

const ALIGN = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
} as const;

/** Container flex. */
export function GenUIStack({ props, children }: GenUINodeProps) {
  const direction = propString(props, 'direction', 'column') === 'row' ? 'row' : 'column';
  const gapRaw = propString(props, 'gap', 'md');
  const gap = (gapRaw in GAPS ? gapRaw : 'md') as keyof typeof GAPS;
  const alignRaw = propString(props, 'align', 'stretch');
  const align = (alignRaw in ALIGN ? alignRaw : 'stretch') as keyof typeof ALIGN;
  const wrap = propString(props, 'wrap') === 'true' || props?.wrap === true;
  const justify = propString(props, 'justify');

  return (
    <div
      className={cn(
        'genui-stack flex min-w-0',
        direction === 'row' ? 'flex-row' : 'flex-col',
        GAPS[gap],
        ALIGN[align],
        wrap && 'flex-wrap',
        justify === 'center' && 'justify-center',
        justify === 'between' && 'justify-between',
        justify === 'end' && 'justify-end',
      )}
    >
      {children}
    </div>
  );
}

/** Grade responsiva por container query (`.genui-grid` em globals.css). */
export function GenUIGrid({ props, children }: GenUINodeProps) {
  const columns = Math.min(4, Math.max(1, Math.round(propNumber(props, 'columns', 2) ?? 2)));
  const gapRaw = propString(props, 'gap', 'md');
  const gap = (gapRaw in GAPS ? gapRaw : 'md') as keyof typeof GAPS;
  return (
    <div className="genui-grid min-w-0" data-columns={columns} data-gap={gap}>
      {children}
    </div>
  );
}
