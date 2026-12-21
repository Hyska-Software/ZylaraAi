/**
 * Tom semântico único para os componentes GenUI.
 *
 * Os tons derivam apenas de props já existentes no contrato (status, trend,
 * resultado de testes, tipo de arquivo/evento). O CSS lê `data-tone` e
 * resolve `--genui-tone`/`--genui-tone-soft`; as classes de texto ficam
 * estáticas para o Tailwind gerar os utilitários.
 */
export type GenUITone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'outline';

/** Texto/ícone tonal (classes estáticas para o scanner do Tailwind). */
export const TONE_TEXT: Record<GenUITone, string> = {
  neutral: 'text-foreground-muted',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  outline: 'text-foreground-subtle',
};

const STATUS_TONES: Record<string, GenUITone> = {
  // checklist / timeline / activityFeed
  done: 'success',
  active: 'accent',
  pending: 'warning',
  disabled: 'neutral',
  error: 'danger',
  // tarefas e handoff
  queued: 'outline',
  accepted: 'accent',
  running: 'accent',
  waiting_input: 'warning',
  waiting_approval: 'warning',
  review: 'warning',
  handoff_pending: 'warning',
  cancelled: 'neutral',
  failed: 'danger',
  declined: 'danger',
  // rotinas, execuções, apps e time
  ok: 'success',
  blocked: 'warning',
  retry: 'warning',
  never: 'outline',
  idle: 'neutral',
  waiting: 'warning',
  offline: 'outline',
  needs_connection: 'warning',
  needs_approval: 'warning',
  // fileChanges
  added: 'success',
  modified: 'accent',
  deleted: 'danger',
  renamed: 'warning',
  untracked: 'outline',
  // eventCard
  scheduled: 'outline',
  ongoing: 'success',
  past: 'neutral',
};

const LIVE_STATUSES = new Set(['active', 'running', 'ongoing']);

/** Tom de qualquer status textual do contrato; desconhecido cai em neutro. */
export function badgeTone(status: string | undefined): GenUITone {
  if (!status) return 'neutral';
  return STATUS_TONES[status] ?? 'neutral';
}

/** `true` para estados "vivos" que podem pulsar (com equivalente estático). */
export function isLiveStatus(status: string | undefined): boolean {
  return Boolean(status && LIVE_STATUSES.has(status));
}

export type GenUIStatusTone = Extract<GenUITone, 'neutral' | 'accent' | 'success' | 'danger'>;

export function timelineTone(status: string | undefined): GenUITone {
  switch (status) {
    case 'done':
      return 'success';
    case 'active':
      return 'accent';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function trendTone(trend: string | undefined): GenUITone {
  if (trend === 'up') return 'success';
  if (trend === 'down') return 'danger';
  return 'neutral';
}

/** Resultado de `testRun`: falhas dominam; só passes confirmam sucesso. */
export function testRunTone(passed: number, failed: number): GenUITone {
  if (failed > 0) return 'danger';
  if (passed > 0) return 'success';
  return 'neutral';
}

export function eventTone(status: string | undefined): GenUITone {
  if (status === 'cancelled') return 'danger';
  if (status === 'ongoing') return 'success';
  if (status === 'past') return 'neutral';
  return 'outline';
}
