import type { CSSProperties } from 'react';

/**
 * Receitas do card de agente e da lista de conversas aninhada da sidebar
 * esquerda de Agents, no padrão do view de Contexto (Clesson): capsule
 * `.ui-menu-item` com seleção tintada pela cor do mascote (mais escura) +
 * brilho/hairline capsule, sem o rail de 3px do `.ui-sidebar-row`.
 *
 * O restante da sidebar (masthead, CTA, busca, seções, canais e footer)
 * continua no rail compartilhado; estes recipes só são aplicados às linhas de
 * agente e às conversas da lista do agente.
 */

/** Pill de contagem no padrão dos tiles inset do Contexto. */
export const AGENT_SIDEBAR_COUNTER_CLASS =
  'shrink-0 rounded-full bg-background/35 px-1.5 text-[10px] font-medium leading-4 tabular-nums text-foreground-subtle ring-1 ring-inset ring-border/55';

/**
 * Shell do card de agente. Hover/foco/seleção são definidos por
 * `.ui-menu-item` + `.ui-agent-row-card` em `globals.css`; `data-no-scale`
 * evita o encolhimento em linhas inteiras.
 */
export const AGENT_SIDEBAR_ITEM_CLASS =
  'ui-menu-item ui-agent-row-card relative flex min-w-0 items-center rounded-2xl';

/**
 * Expõe a cor-base do mascote como custom property para o card selecionado.
 * Avatares sem cor (imagem/emoji) caem no fallback `--accent` do CSS.
 */
export function agentSidebarRowStyle(tint: string | null): CSSProperties | undefined {
  return tint ? ({ '--agent-row-tint': tint } as CSSProperties) : undefined;
}

/**
 * Fade à direita atrás das ações absolutas do card selecionado: acompanha a
 * mistura escura da cor do agente em vez da cor chapada.
 */
export function agentSidebarScrimStyle(active: boolean): CSSProperties | undefined {
  if (!active) return undefined;
  return {
    backgroundImage:
      'linear-gradient(to left, color-mix(in oklab, var(--agent-row-tint, var(--accent)) 46%, var(--surface)), transparent)',
  };
}
