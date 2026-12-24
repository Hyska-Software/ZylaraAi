/**
 * Receitas do card de agente da sidebar esquerda de Agents, no padrão do view
 * de Contexto (Clesson): capsule `.ui-menu-item` com seleção `accent-soft` +
 * hairline accent, sem o rail de 3px do `.ui-sidebar-row`.
 *
 * O restante da sidebar (masthead, CTA, busca, seções e footer) continua no
 * rail compartilhado; estes recipes só são aplicados às linhas de agente.
 */

/** Pill de contagem no padrão dos tiles inset do Contexto. */
export const AGENT_SIDEBAR_COUNTER_CLASS =
  'shrink-0 rounded-full bg-background/35 px-1.5 text-[10px] font-medium leading-4 tabular-nums text-foreground-subtle ring-1 ring-inset ring-border/55';

/**
 * Shell do card de agente. O hover, o menu aberto e a seleção vêm de
 * `.ui-menu-item`; `focus-within` cobre o foco no botão interno e
 * `data-no-scale` evita o encolhimento em linhas inteiras.
 */
export const AGENT_SIDEBAR_ITEM_CLASS =
  'ui-menu-item relative flex min-w-0 items-center rounded-2xl ' +
  'focus-within:bg-surface-hover/65 focus-within:text-foreground focus-within:ring-1 focus-within:ring-inset focus-within:ring-border/80 ' +
  'has-[[data-state=open]]:bg-surface-hover/65 has-[[data-state=open]]:ring-1 has-[[data-state=open]]:ring-inset has-[[data-state=open]]:ring-border/80 ' +
  'data-[selected=true]:focus-within:bg-accent-soft data-[selected=true]:focus-within:text-accent data-[selected=true]:focus-within:ring-accent/30 ' +
  'data-[selected=true]:has-[[data-state=open]]:bg-accent-soft data-[selected=true]:has-[[data-state=open]]:ring-accent/30';

/**
 * Fade à direita atrás das ações absolutas. Em repouso acompanha a sidebar;
 * em hover/foco/menu aberto acompanha a superfície do capsule; selecionado
 * usa `accent-soft`.
 */
export function agentSidebarScrimClass(active: boolean): string {
  return active
    ? 'from-accent-soft'
    : 'from-surface group-hover:from-surface-hover group-focus-within:from-surface-hover group-has-[[data-state=open]]:from-surface-hover';
}
