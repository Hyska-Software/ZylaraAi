import type { GenUIComponent } from '@/lib/genui/types';

/** Tipos exclusivos do layout de Agentes (espelham `surfaces: ["agent"]`). */
const AGENT_ONLY_TYPES = new Set([
  'agentActionCard',
  'taskCard',
  'taskBoard',
  'handoffCard',
  'agentMessage',
  'routineCard',
  'routineRuns',
  'appCall',
  'teamPulse',
]);

/** Componentes que já trazem moldura própria de dado/visualização. */
const DATA_TYPES = new Set([
  'chart',
  'table',
  'gauge',
  'funnel',
  'waterfall',
  'heatmap',
  'scatter',
  'radar',
  'candlestick',
  'mindmap',
  'mindmapExplorer',
  'diagram',
  'equation',
  'annotatedCode',
  'codeDiff',
  'terminal',
  'fileChanges',
  'testRun',
  'code',
]);

export type GenUICardRole = 'default' | 'kpi' | 'data' | 'actionable' | 'agent';

/** `true` quando o card contém ações/escolhas diretas (painéis acionáveis). */
export function cardHasActions(node: GenUIComponent): boolean {
  return (node.children ?? []).some((child) => child.type === 'actions' || child.type === 'choices');
}

function containsStat(node: GenUIComponent): boolean {
  if (node.type === 'stat') return true;
  return node.type === 'grid' && (node.children ?? []).some((child) => child.type === 'stat');
}

/**
 * Papel visual do card, derivado deterministicamente dos filhos declarados.
 * O CSS usa `data-genui-role` para ajustar brilho, espaçamento e moldura.
 */
export function cardRole(node: GenUIComponent): GenUICardRole {
  const children = node.children ?? [];
  const types = children.map((child) => child.type);
  if (types.some((type) => AGENT_ONLY_TYPES.has(type))) return 'agent';
  if (children.some(containsStat)) return 'kpi';
  if (types.some((type) => DATA_TYPES.has(type))) return 'data';
  if (types.some((type) => type === 'actions' || type === 'choices')) return 'actionable';
  return 'default';
}

const NUMERIC_LIKE =
  /^[-−+]?\s*(?:R\$|US\$|\$|€|£)?\s*\d[\d.,\s]*%?\s*(?:mil|mi|bi|k|m|b|[a-zA-Z]{1,3})?$/i;

/** Reconhece valores numéricos/monetários já formatados (ex.: `R$ 6,2 mi`, `42%`). */
export function isNumericLike(text: string): boolean {
  const value = text.trim();
  if (!value) return false;
  return NUMERIC_LIKE.test(value);
}

/**
 * Marca quais colunas da tabela são numéricas (≥ 70% de células reconhecidas)
 * para alinhamento à direita e `tabular-nums`, sem depender de metadados.
 */
export function numericColumns(rows: string[][], columnCount: number): boolean[] {
  return Array.from({ length: columnCount }, (_, column) => {
    const cells = rows
      .map((row) => (row[column] ?? '').trim())
      .filter((cell) => cell !== '' && cell !== '—' && cell !== '-');
    if (!cells.length) return false;
    const numeric = cells.filter(isNumericLike).length;
    return numeric / cells.length >= 0.7;
  });
}
