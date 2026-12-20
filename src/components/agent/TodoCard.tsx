import { CheckCircle2, Circle, ListTodo, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ProgressBar } from '@/components/ui';
import type { TodoItem, TodoStatus } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  AGENT_INFO_BODY,
  AGENT_INFO_CARD,
  AGENT_INFO_HEADER,
  AGENT_INFO_META,
  AGENT_INFO_TILE,
  AGENT_INFO_TILE_TONES,
  AGENT_INFO_TITLE,
  type AgentInfoTone,
} from './agentInfoStyles';

export interface TodoCardProps {
  todos: TodoItem[];
  className?: string;
  /**
   * `true` (default) gives the list its own max-height/scroll so a long list
   * never pushes the transcript (F-09). `false` lets the host own the only
   * scroll surface (the composer popover), avoiding nested wheel traps.
   */
  scrollable?: boolean;
}

const STATUS_META: Record<
  TodoStatus,
  { labelKey: string; Icon: typeof Circle; tone: AgentInfoTone }
> = {
  pending: { labelKey: 'todo.status.pending', Icon: Circle, tone: 'neutral' },
  in_progress: {
    labelKey: 'todo.status.inProgress',
    Icon: LoaderCircle,
    tone: 'accent',
  },
  completed: { labelKey: 'todo.status.completed', Icon: CheckCircle2, tone: 'success' },
};

/**
 * Lista de tarefas do agente no padrão Clesson: cartão com topo iluminado,
 * cabeçalho com ícone em tile, resumo tabular, barra de progresso tokenizada
 * e linhas com marcador de status em pílula. O status nunca é transmitido só
 * por cor: cada item mantém o rótulo textual para leitores de tela.
 * By default the list has a max-height and its own scroll (`tabIndex=0`) so 50
 * items never push the transcript (F-09); `scrollable={false}` disables that
 * when the host already provides the single scroll surface.
 */
export function TodoCard({ todos, className, scrollable = true }: TodoCardProps) {
  const { t } = useTranslation('agents');
  if (todos.length === 0) return null;

  const total = todos.length;
  const done = todos.filter((todo) => todo.status === 'completed').length;
  const inProgress = todos.filter((todo) => todo.status === 'in_progress').length;
  const percent = Math.round((done / total) * 100);
  const allDone = done === total;

  return (
    <section aria-label={t('todo.aria')} className={cn(AGENT_INFO_CARD, className)}>
      <header className={AGENT_INFO_HEADER}>
        <span
          aria-hidden
          className={cn(
            AGENT_INFO_TILE,
            AGENT_INFO_TILE_TONES[allDone ? 'success' : 'accent'],
          )}
        >
          <ListTodo className="size-4" strokeWidth={1.75} />
        </span>
        <h3 className={cn(AGENT_INFO_TITLE, 'flex-1')}>{t('todo.title')}</h3>
        <span className={cn(AGENT_INFO_META, 'max-w-[58%] text-right')}>
          {t('todo.summary', { count: total, done, total })}
          {inProgress > 0 ? ` · ${t('todo.inProgress', { count: inProgress })}` : ''}
        </span>
      </header>

      <div className={AGENT_INFO_BODY}>
        <ProgressBar
          value={percent}
          size="sm"
          tone="accent"
          className="h-1.5"
          label={t('todo.progressAria', { percent })}
        />

        <ul
          aria-label={t('todo.listAria')}
          tabIndex={scrollable ? 0 : undefined}
          className={cn(
            'flex min-w-0 flex-col gap-0.5',
            scrollable &&
              'max-h-64 overflow-y-auto overscroll-contain pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
          )}
        >
          {todos.map((todo, index) => {
            const meta = STATUS_META[todo.status] ?? STATUS_META.pending;
            const Icon = meta.Icon;
            return (
              <li
                key={`${index}-${todo.content}`}
                className="flex min-w-0 items-start gap-2.5 rounded-lg px-1 py-1.5 text-[12px] leading-relaxed transition-colors duration-150 hover:bg-surface-hover/50 motion-reduce:transition-none"
              >
                <span
                  aria-hidden
                  className={cn(
                    'flex size-5 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
                    AGENT_INFO_TILE_TONES[meta.tone],
                  )}
                >
                  <Icon
                    className={cn(
                      'size-3',
                      todo.status === 'in_progress' && 'animate-spin motion-reduce:animate-none',
                    )}
                    strokeWidth={1.75}
                  />
                </span>
                <span
                  className={cn(
                    'min-w-0 break-words pt-0.5',
                    todo.status === 'completed'
                      ? 'text-foreground-muted line-through'
                      : todo.status === 'in_progress'
                        ? 'font-medium text-foreground'
                        : 'text-foreground-muted',
                  )}
                >
                  {todo.content}
                </span>
                <span className="sr-only"> — {t(meta.labelKey as never)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
