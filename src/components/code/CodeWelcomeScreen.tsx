import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowUpRight,
  Bug,
  CodeXml,
  FlaskConical,
  Folder,
  FolderGit2,
  FolderOpen,
  GitBranch,
  History,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { AgentIconTile, AgentSurface } from '@/components/agents/AgentSurfaces';
import { Button } from '@/components/ui';
import { Slot } from '@/components/plugins/ui/Slot';
import { useReduceMotion } from '@/components/layout/hooks';
import { useUiStore } from '@/lib/store';
import type { Workspace } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useWorkspaces } from './useWorkspaces';

const SUGGESTIONS = [
  {
    icon: CodeXml,
    titleKey: 'code:welcome.suggestion.explain.title',
    descriptionKey: 'code:welcome.suggestion.explain.description',
    promptKey: 'code:welcome.suggestion.explain.prompt',
  },
  {
    icon: Bug,
    titleKey: 'code:welcome.suggestion.bug.title',
    descriptionKey: 'code:welcome.suggestion.bug.description',
    promptKey: 'code:welcome.suggestion.bug.prompt',
  },
  {
    icon: FlaskConical,
    titleKey: 'code:welcome.suggestion.tests.title',
    descriptionKey: 'code:welcome.suggestion.tests.description',
    promptKey: 'code:welcome.suggestion.tests.prompt',
  },
] as const;

/** Fills the composer through the same event the Chat welcome screen uses. */
function fillComposer(text: string): void {
  window.dispatchEvent(new CustomEvent<string>('zylara:suggest', { detail: text }));
}

function folderIcon(workspace: Workspace): LucideIcon {
  return workspace.git ? FolderGit2 : Folder;
}

interface WorkspaceRecentsProps {
  workspaces: Workspace[];
  disabled: boolean;
  reduceMotion: boolean;
  onSelect: (workspace: Workspace) => void;
}

/** "Workspaces recentes" — reabre uma pasta já registrada sem criar sessão. */
function WorkspaceRecents({ workspaces, disabled, reduceMotion, onSelect }: WorkspaceRecentsProps) {
  const { t } = useTranslation('code');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="mt-8 w-full text-left">
      <div
        className="agent-reveal mb-3 flex items-center gap-2 px-1"
        style={reduceMotion ? undefined : { animationDelay: '140ms' }}
      >
        <AgentIconTile icon={History} size="sm" tone="neutral" />
        <h2
          id={titleId}
          className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
        >
          {t('code:welcome.recents')}
        </h2>
      </div>
      <AgentSurface className="overflow-hidden rounded-2xl">
        <ul>
          {workspaces.map((workspace) => {
            const Icon = folderIcon(workspace);
            return (
              <li key={workspace.id} className="border-b border-border/60 last:border-b-0">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSelect(workspace)}
                  className="group flex min-h-14 w-full min-w-0 items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-surface-hover/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-60 sm:px-4"
                >
                  <AgentIconTile icon={Icon} size="md" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-foreground">
                      {workspace.name}
                    </span>
                    <span
                      className="mt-0.5 block truncate font-mono text-[11px] leading-relaxed text-foreground-subtle"
                      title={workspace.path}
                    >
                      {workspace.path}
                    </span>
                  </span>
                  {workspace.git ? (
                    <span className="hidden shrink-0 items-center gap-1 text-[11px] text-foreground-subtle sm:flex">
                      <GitBranch aria-hidden="true" className="size-3" strokeWidth={1.75} />
                      <span className="max-w-24 truncate">{workspace.git.branch}</span>
                    </span>
                  ) : null}
                  <ArrowUpRight
                    aria-hidden="true"
                    className={cn(
                      'size-3.5 shrink-0 text-foreground-subtle transition-colors duration-200 group-hover:text-accent',
                      !reduceMotion &&
                        'transition-transform ease-out-soft group-hover:-translate-y-0.5',
                    )}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </AgentSurface>
    </section>
  );
}

/**
 * Empty center of the Code layout (docs/goals/code-harness/WORKBENCH.md §8.1):
 * subtle dot-grid backdrop without glow, unframed hero, framed suggestion cards
 * and a framed recent-workspace list.
 *
 * Sem workspace o Code não é um chat solto: é a tela de abertura de pasta, com
 * a lista de workspaces recentes (dados reais do backend). Com workspace ativo,
 * mostra o caminho/branch e as sugestões de tarefa que preenchem o composer
 * (sem enviar nada).
 */
export function CodeWelcomeScreen() {
  const { t } = useTranslation('code');
  const reduceMotion = useReduceMotion();
  const suggestionsId = useId();
  const activeWorkspaceId = useUiStore((state) => state.activeWorkspaceId);
  const setActiveWorkspace = useUiStore((state) => state.setActiveWorkspace);
  const { workspaces, loading, loaded, error, openFolder } = useWorkspaces();
  const [opening, setOpening] = useState(false);

  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;
  const recents = activeWorkspace
    ? workspaces.filter((workspace) => workspace.id !== activeWorkspace.id)
    : workspaces;

  useEffect(() => {
    if (!activeWorkspace) return;
    /* The composer stays mounted when switching Chat ↔ Code; focusing it keeps
       the Code welcome keyboard-first like the Chat one. */
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('zylara:focus-composer'));
    });
    return () => cancelAnimationFrame(frame);
  }, [activeWorkspace]);

  const handleOpenFolder = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await openFolder();
    } finally {
      setOpening(false);
    }
  };

  const loadingList = loading && !loaded;
  const ActiveIcon = activeWorkspace ? folderIcon(activeWorkspace) : FolderOpen;

  return (
    <div className="relative isolate flex min-h-full w-full flex-col items-center justify-center self-stretch overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="agent-grid absolute inset-0" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center px-5 pb-10 pt-6 text-center sm:px-6 sm:pt-10">
        <div className="agent-reveal flex flex-col items-center">
          <span className="agent-frame relative flex size-14 items-center justify-center rounded-2xl bg-surface-raised/80 text-accent backdrop-blur-sm">
            <ActiveIcon aria-hidden="true" className="size-7" strokeWidth={1.75} />
          </span>

          {activeWorkspace ? (
            <>
              <h1 className="mt-5 text-[32px] font-semibold leading-tight tracking-tight text-foreground">
                {t('code:welcome.active.title')}
              </h1>
              <p className="mt-2.5 max-w-md text-[15px] leading-relaxed text-foreground-muted">
                {t('code:welcome.active.description')}
              </p>

              <div className="mt-5 flex max-w-full flex-wrap items-center justify-center gap-2">
                <span className="agent-frame flex max-w-full min-w-0 items-center gap-1.5 rounded-full bg-surface-raised/70 px-3 py-1.5 text-[11px] text-foreground-muted backdrop-blur-sm">
                  <ActiveIcon
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-accent"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 truncate font-medium text-foreground">
                    {activeWorkspace.name}
                  </span>
                  {activeWorkspace.git ? (
                    <>
                      <span aria-hidden="true" className="text-foreground-subtle">
                        ·
                      </span>
                      <GitBranch
                        aria-hidden="true"
                        className="size-3 shrink-0 text-accent"
                        strokeWidth={1.75}
                      />
                      <span className="max-w-40 truncate">{activeWorkspace.git.branch}</span>
                      {activeWorkspace.git.dirty ? (
                        <>
                          <span
                            aria-hidden="true"
                            title={t('code:welcome.dirty')}
                            className="size-1.5 shrink-0 rounded-full bg-warning"
                          />
                          <span className="sr-only">{t('code:welcome.dirty')}</span>
                        </>
                      ) : null}
                    </>
                  ) : null}
                </span>
                <span className="agent-frame flex max-w-full min-w-0 items-center rounded-full bg-surface-raised/70 px-3 py-1.5 font-mono text-[10.5px] text-foreground-subtle backdrop-blur-sm">
                  <span className="min-w-0 truncate" title={activeWorkspace.path}>
                    {activeWorkspace.path}
                  </span>
                </span>
              </div>
            </>
          ) : (
            <>
              <h1 className="mt-5 text-[32px] font-semibold leading-tight tracking-tight text-foreground">
                {t('code:welcome.noFolder.title')}
              </h1>
              <p className="mt-2.5 max-w-md text-[15px] leading-relaxed text-foreground-muted">
                {t('code:welcome.noFolder.description')}
              </p>
            </>
          )}
        </div>

        {activeWorkspace ? (
          <section aria-labelledby={suggestionsId} className="mt-8 w-full">
            <div
              className="agent-reveal mb-3 flex items-center justify-center gap-2"
              style={reduceMotion ? undefined : { animationDelay: '70ms' }}
            >
              <AgentIconTile icon={Sparkles} size="sm" />
              <h2
                id={suggestionsId}
                className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
              >
                {t('code:welcome.suggestionsLabel')}
              </h2>
            </div>

            <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-3">
              {SUGGESTIONS.map((suggestion, index) => {
                const Icon = suggestion.icon;
                return (
                  <button
                    key={suggestion.titleKey}
                    type="button"
                    onClick={() => fillComposer(t(suggestion.promptKey))}
                    style={reduceMotion ? undefined : { animationDelay: `${110 + index * 45}ms` }}
                    className={cn(
                      'ui-card agent-reveal group flex h-full flex-col items-start gap-3 overflow-hidden rounded-2xl bg-surface p-3.5 text-left',
                      'transition-colors duration-150 hover:bg-surface-hover',
                      !reduceMotion && 'agent-lift',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                    )}
                  >
                    <span className="flex w-full items-start justify-between gap-2">
                      <AgentIconTile
                        icon={Icon}
                        tone="accent"
                        className={cn(
                          'transition-transform duration-150 ease-out-soft',
                          !reduceMotion && 'group-hover:scale-105',
                        )}
                      />
                      <ArrowUpRight
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 size-3.5 shrink-0 text-foreground-subtle transition-colors duration-150 group-hover:text-accent',
                          !reduceMotion &&
                            'transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5',
                        )}
                      />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium text-foreground">
                        {t(suggestion.titleKey)}
                      </span>
                      <span className="mt-1 block text-[12px] leading-relaxed text-foreground-muted">
                        {t(suggestion.descriptionKey)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <>
            <div
              className="agent-reveal mt-6 flex flex-wrap items-center justify-center gap-2"
              style={reduceMotion ? undefined : { animationDelay: '70ms' }}
            >
              {loadingList ? (
                <Button variant="secondary" size="md" loading>
                  {t('code:welcome.loadingWorkspaces')}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  loading={opening}
                  leftIcon={<FolderOpen className="size-4" />}
                  onClick={() => void handleOpenFolder()}
                >
                  {t('code:welcome.openFolder')}
                </Button>
              )}
            </div>

            {error ? (
              <p
                role="alert"
                className="agent-frame-strong mt-4 flex max-w-md items-start gap-2 rounded-xl bg-danger-soft px-3.5 py-2.5 text-left text-[12px] leading-relaxed text-danger"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0"
                  strokeWidth={1.75}
                />
                <span>{t('code:welcome.loadError', { error })}</span>
              </p>
            ) : null}

            {recents.length > 0 ? (
              <WorkspaceRecents
                workspaces={recents.slice(0, 4)}
                disabled={opening}
                reduceMotion={reduceMotion}
                onSelect={(workspace) => setActiveWorkspace(workspace.id)}
              />
            ) : null}

            {!loadingList && recents.length === 0 ? (
              <p className="agent-frame mt-6 max-w-md rounded-xl bg-surface/60 px-4 py-3 text-[12px] leading-relaxed text-foreground-subtle backdrop-blur-sm">
                {t('code:welcome.empty')}
              </p>
            ) : null}
          </>
        )}

        <Slot
          name="code.welcome.actions"
          owner={{ workspaceId: activeWorkspace?.id ?? null }}
        />
      </div>
    </div>
  );
}

export default CodeWelcomeScreen;
