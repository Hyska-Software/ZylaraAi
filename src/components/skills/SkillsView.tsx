import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Eye,
  FolderOpen,
  Lock,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { SkillSummary } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useAppStore, useUiStore } from '@/lib/store';
import {
  Badge,
  Button,
  IconButton,
  Input,
  ScrollArea,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { LayoutTopRow } from '@/components/layout/LayoutTopRow';
import {
  countSkillsByOrigin,
  groupSkillsBySource,
  localizedSkillMeta,
  skillSourceMeta,
  type SkillSourceMeta,
} from './sources';
import { SkillPreviewDialog } from './SkillPreviewDialog';

type SkillsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; skills: SkillSummary[] };

type SkillTab = 'all' | 'zylara' | 'external' | 'bundled';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface SkillCardProps {
  skill: SkillSummary;
  meta: SkillSourceMeta;
  busySkill: string | null;
  confirming: string | null;
  onToggle: (skill: SkillSummary, enabled: boolean) => void;
  onPreview: (skill: SkillSummary) => void;
  onRequestDelete: (skill: SkillSummary) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (skill: SkillSummary) => void;
}

function SkillCard({
  skill,
  meta,
  busySkill,
  confirming,
  onToggle,
  onPreview,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: SkillCardProps) {
  const { t } = useTranslation('library');
  const display = localizedSkillMeta(skill);
  const busy = busySkill === skill.name;
  const askingDelete = confirming === skill.name;
  const SourceIcon = meta.icon;

  return (
    <li
      aria-busy={busy || undefined}
      className={cn(
        'group flex items-start gap-3 rounded-xl bg-surface-raised/40 p-3 transition-colors',
        'hover:bg-surface-hover/60',
      )}
    >
      <button
        type="button"
        onClick={() => onPreview(skill)}
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
      >
        <span
          className={cn(
            'flex size-[38px] shrink-0 items-center justify-center rounded-lg',
            meta.external ? 'bg-surface-active text-foreground-muted' : 'bg-accent-soft text-accent',
          )}
        >
          <SourceIcon aria-hidden className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                'font-mono text-[12px] font-medium',
                skill.enabled ? 'text-foreground' : 'text-foreground-muted',
              )}
            >
              {display.name}
            </span>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {!skill.enabled ? (
              <Badge tone="muted">{t('library:skills.view.disabledBadge')}</Badge>
            ) : null}
          </span>
          <span
            className={cn(
              'mt-0.5 block line-clamp-2 text-[11.5px] leading-relaxed',
              skill.enabled ? 'text-foreground-muted' : 'text-foreground-subtle',
            )}
          >
            {display.description}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[10.5px] text-foreground-subtle">
            <span>{meta.groupLabel}</span>
            {display.name !== skill.name ? (
              <>
                <span aria-hidden>·</span>
                <span className="font-mono">{skill.name}</span>
              </>
            ) : null}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-1.5">
        {askingDelete ? (
          <div
            role="group"
            aria-label={t('library:skills.view.deleteConfirmAria', { name: skill.name })}
            className="flex items-center gap-1.5"
          >
            <span className="text-[11px] font-medium text-danger">
              {t('library:skills.view.deleteQuestion')}
            </span>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancelDelete}>
              {t('common:actions.cancel')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              loading={busy}
              onClick={() => onConfirmDelete(skill)}
            >
              {t('common:actions.delete')}
            </Button>
          </div>
        ) : (
          <>
            <Switch
              checked={skill.enabled}
              disabled={busy}
              onCheckedChange={(checked) => onToggle(skill, checked)}
              aria-label={t('library:skills.view.enableAria', { name: skill.name })}
              className="mt-0.5"
            />
            <IconButton
              label={t('library:skills.view.previewAria', { name: skill.name })}
              size="sm"
              disabled={busy}
              onClick={() => onPreview(skill)}
            >
              <Eye className="size-4" />
            </IconButton>
            {skill.deletable ? (
              <IconButton
                label={t('library:skills.view.deleteAria', { name: skill.name })}
                size="sm"
                disabled={busy}
                className="hover:text-danger"
                onClick={() => onRequestDelete(skill)}
              >
                <Trash2 className="size-4" />
              </IconButton>
            ) : null}
          </>
        )}
      </div>
    </li>
  );
}

interface SkillGroupProps {
  meta: SkillSourceMeta;
  headingId: string;
  skills: SkillSummary[];
  busySkill: string | null;
  confirming: string | null;
  onToggle: (skill: SkillSummary, enabled: boolean) => void;
  onPreview: (skill: SkillSummary) => void;
  onRequestDelete: (skill: SkillSummary) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (skill: SkillSummary) => void;
}

function SkillGroup({
  meta,
  headingId,
  skills,
  busySkill,
  confirming,
  onToggle,
  onPreview,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: SkillGroupProps) {
  const { t } = useTranslation('library');
  if (!skills.length) return null;
  const GroupIcon = meta.icon;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <GroupIcon aria-hidden className="size-4 text-foreground-subtle" />
        <h2 id={headingId} className="text-[13px] font-semibold tracking-tight text-foreground">
          {meta.groupLabel}
        </h2>
        <Badge tone="muted">{skills.length}</Badge>
        {meta.external ? (
          <Badge tone="outline">
            <Lock aria-hidden className="size-2.5" />
            {t('library:skills.view.readOnly')}
          </Badge>
        ) : null}
      </div>
      <ul className="grid gap-2 xl:grid-cols-2">
        {skills.map((skill) => (
          <SkillCard
            key={`${skill.source}-${skill.name}`}
            skill={skill}
            meta={meta}
            busySkill={busySkill}
            confirming={confirming}
            onToggle={onToggle}
            onPreview={onPreview}
            onRequestDelete={onRequestDelete}
            onCancelDelete={onCancelDelete}
            onConfirmDelete={onConfirmDelete}
          />
        ))}
      </ul>
    </section>
  );
}

export interface SkillsViewProps {
  /**
   * Overrides the default "back to chat" navigation. The Code layout opens the
   * same page in its center column and returns to the agent session instead
   * (docs/goals/chat-code-layout/PLAN.md §3.2).
   */
  onBack?: () => void;
  /** Label of the back action (defaults to the Chat copy). */
  backLabel?: string;
}

/**
 * Skills manager rendered as the main view in place of the chat column
 * (FILES §7.4): list grouped by origin, per-skill enable switch, inline
 * deletion for user skills. It owns its 40px chrome row so the page never
 * leaves a blank strip above its header; the chat stays mounted behind it.
 */
export function SkillsView({ onBack, backLabel }: SkillsViewProps = {}) {
  const { t } = useTranslation('library');
  const reloadSettings = useAppStore((state) => state.reloadSettings);
  const setActiveView = useUiStore((state) => state.setActiveView);
  const handleBack = onBack ?? (() => setActiveView('chat'));

  const [state, setState] = useState<SkillsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<SkillTab>('all');
  const [busySkill, setBusySkill] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [previewSkill, setPreviewSkill] = useState<SkillSummary | null>(null);
  const [openingFolder, setOpeningFolder] = useState(false);
  const rawId = useId();
  const idPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const viewRef = useRef<HTMLElement | null>(null);

  // The view replaces the chat: move focus into it so keyboard users do not
  // stay on a control that was just unmounted.
  useEffect(() => {
    viewRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .getSkills()
      .then((skills) => {
        if (!cancelled) setState({ status: 'ready', skills });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', message: describeError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const applySkills = (skills: SkillSummary[]) => setState({ status: 'ready', skills });

  const toggleSkill = async (skill: SkillSummary, enabled: boolean) => {
    setBusySkill(skill.name);
    try {
      const skills = await api.setSkillEnabled(skill.name, enabled);
      // The command persists `disabled_skills` on the backend; refresh the store
      // so a later saveSettings cannot overwrite it with the stale list.
      await reloadSettings();
      applySkills(skills);
    } catch (error) {
      toast.error(t('library:skills.view.updateError'), { description: describeError(error) });
    } finally {
      setBusySkill(null);
    }
  };

  const deleteSkill = async (skill: SkillSummary) => {
    setBusySkill(skill.name);
    try {
      const skills = await api.deleteSkill(skill.name);
      await reloadSettings();
      applySkills(skills);
      setConfirming(null);
      toast.success(t('library:skills.view.deleted'), { description: skill.name });
    } catch (error) {
      toast.error(t('library:skills.view.deleteError'), { description: describeError(error) });
    } finally {
      setBusySkill(null);
    }
  };

  const openSkillsFolder = async () => {
    setOpeningFolder(true);
    try {
      await api.openSkillsDir();
    } catch (error) {
      toast.error(t('library:skills.view.openFolderError'), { description: describeError(error) });
    } finally {
      setOpeningFolder(false);
    }
  };

  const skills = state.status === 'ready' ? state.skills : [];
  const counts = useMemo(() => countSkillsByOrigin(skills), [skills]);
  const hasExternal = skills.some((skill) => skillSourceMeta(skill.source).external);
  const hasDisabled = skills.some((skill) => !skill.enabled);
  const filteredSkills = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matching = needle
      ? skills.filter((skill) => {
          const display = localizedSkillMeta(skill);
          return [display.name, display.description, skill.name, skill.source, skillSourceMeta(skill.source).label]
            .some((value) => value.toLowerCase().includes(needle));
        })
      : skills;
    if (tab === 'zylara') return matching.filter((skill) => skill.source === 'user');
    if (tab === 'bundled') return matching.filter((skill) => skill.source === 'bundled');
    if (tab === 'external') {
      return matching.filter((skill) => skillSourceMeta(skill.source).external);
    }
    return matching;
  }, [skills, query, tab]);
  const groups = useMemo(() => groupSkillsBySource(filteredSkills), [filteredSkills]);

  const groupProps = {
    busySkill,
    confirming,
    onToggle: (skill: SkillSummary, enabled: boolean) => void toggleSkill(skill, enabled),
    onPreview: setPreviewSkill,
    onRequestDelete: (skill: SkillSummary) => setConfirming(skill.name),
    onCancelDelete: () => setConfirming(null),
    onConfirmDelete: (skill: SkillSummary) => void deleteSkill(skill),
  };

  const renderContent = () => {
    if (state.status === 'loading') {
      return (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-raised/20 px-6 py-12 text-center">
          <Spinner
            size="md"
            className="text-accent"
            label={t('library:skills.view.loadingLabel')}
          />
          <span className="text-xs text-foreground-muted">{t('library:skills.view.loading')}</span>
        </div>
      );
    }

    if (state.status === 'error') {
      return (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-raised/20 px-6 py-12 text-center">
          <AlertTriangle aria-hidden className="size-6 text-danger" />
          <p className="text-[13px] font-medium text-foreground">
            {t('library:skills.view.loadErrorTitle')}
          </p>
          <p className="max-w-md text-[12px] text-foreground-muted">{state.message}</p>
          <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
            {t('library:skills.view.retry')}
          </Button>
        </div>
      );
    }

    if (!skills.length) {
      return (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-raised/20 px-6 py-12 text-center">
          <BookOpen aria-hidden className="size-6 text-foreground-subtle" />
          <p className="text-[13px] font-medium text-foreground">
            {t('library:skills.view.emptyTitle')}
          </p>
          <p className="max-w-md text-[12px] text-foreground-muted">
            <Trans
              ns="library"
              i18nKey="skills.view.emptyDescription"
              values={{ file: 'SKILL.md' }}
              components={{ code: <code className="font-mono" /> }}
            />
          </p>
          <Button
            size="sm"
            variant="secondary"
            loading={openingFolder}
            onClick={() => void openSkillsFolder()}
          >
            <FolderOpen aria-hidden className="size-3.5" />
            {t('library:skills.view.openFolder')}
          </Button>
        </div>
      );
    }

    if (!filteredSkills.length) {
      return (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-surface-raised/20 px-6 py-12 text-center">
          <Search aria-hidden className="size-6 text-foreground-subtle" />
          <p className="text-[13px] font-medium text-foreground">
            {t('library:skills.view.filteredEmptyTitle')}
          </p>
          <p className="max-w-md text-[12px] text-foreground-muted">
            {t('library:skills.view.filteredEmptyBody')}
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setQuery('');
              setTab('all');
            }}
          >
            {t('library:skills.view.clearSearch')}
          </Button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-5">
        {hasDisabled ? (
          <p
            role="note"
            className="mx-0 rounded-xl bg-warning-soft/30 px-3 py-2 text-[11px] leading-relaxed text-warning"
          >
            {t('library:skills.view.disabledNote')}
          </p>
        ) : null}

        {groups.map((group, index) => (
          <SkillGroup
            key={group.source}
            meta={group.meta}
            headingId={`${idPrefix}-group-${index}`}
            skills={group.skills}
            {...groupProps}
          />
        ))}

        <p className="flex items-start gap-2 rounded-xl bg-surface px-3 py-2.5 text-[11px] leading-relaxed text-foreground-muted">
          <BookOpen aria-hidden className="mt-0.5 size-3.5 shrink-0 text-foreground-subtle" />
          <span>
            <Trans
              ns="library"
              i18nKey="skills.view.createNote"
              values={{ path: 'skills/<nome>/SKILL.md' }}
              components={{ code: <code className="font-mono text-foreground" /> }}
            />
          </span>
        </p>
      </div>
    );
  };

  return (
    <section
      ref={viewRef}
      tabIndex={-1}
      aria-label={t('library:skills.view.aria')}
      className="flex h-full min-h-0 flex-col overflow-hidden bg-background outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
    >
      <LayoutTopRow
        className="border-b border-border px-3"
        leading={
          <div className="flex min-w-0 items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<ArrowLeft className="size-4" />}
              onClick={() => handleBack()}
            >
              {backLabel ?? t('library:skills.view.back')}
            </Button>
            <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
            <BookOpen aria-hidden className="size-4 shrink-0 text-accent" strokeWidth={2} />
            <h1 className="min-w-0 truncate text-[13px] font-semibold text-foreground">
              {t('library:skills.view.title')}
            </h1>
            <span className="shrink-0 rounded-full bg-surface-active px-2 py-0.5 text-[10.5px] text-foreground-muted">
              {skills.length}
            </span>
          </div>
        }
      >
        <Button
          size="sm"
          variant="secondary"
          loading={openingFolder}
          leftIcon={<FolderOpen className="size-3.5" />}
          onClick={() => void openSkillsFolder()}
        >
          {t('library:skills.view.openFolder')}
        </Button>
      </LayoutTopRow>

      <header className="flex shrink-0 flex-col gap-2 border-b border-border px-5 pb-3 pt-3">
        <p className="text-[12px] leading-relaxed text-foreground-muted">
          {t('library:skills.view.description')}
        </p>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
            />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('library:skills.view.searchPlaceholder')}
              aria-label={t('library:skills.view.searchPlaceholder')}
              className="h-8 pl-8 text-[12px]"
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('library:skills.view.refreshAria')}
            title={t('library:skills.view.refresh')}
            onClick={() => setAttempt((value) => value + 1)}
          >
            <RefreshCw aria-hidden className="size-3.5" />
          </Button>
        </div>
      </header>

      {state.status === 'ready' && hasExternal ? (
        <div
          role="note"
          aria-label={t('library:skills.view.tabs.external')}
          className="mx-5 mt-3 flex items-start gap-2 rounded-xl bg-accent-soft/40 px-3 py-2 text-[12px] text-accent"
        >
          <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-accent/90">
            {t('library:skills.view.externalNote')}
          </p>
        </div>
      ) : null}

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as SkillTab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsList className="mx-5 mt-3 w-fit shrink-0">
          <TabsTrigger value="all">
            {t('library:skills.view.tabs.all')}
            <span className="ml-1.5 text-[10px] text-foreground-subtle">{skills.length}</span>
          </TabsTrigger>
          <TabsTrigger value="zylara">
            {t('library:skills.view.tabs.zylara')}
            <span className="ml-1.5 text-[10px] text-foreground-subtle">{counts.zylara}</span>
          </TabsTrigger>
          <TabsTrigger value="external">
            {t('library:skills.view.tabs.external')}
            <span className="ml-1.5 text-[10px] text-foreground-subtle">{counts.external}</span>
          </TabsTrigger>
          <TabsTrigger value="bundled">
            {t('library:skills.view.tabs.bundled')}
            <span className="ml-1.5 text-[10px] text-foreground-subtle">{counts.bundled}</span>
          </TabsTrigger>
        </TabsList>

        <div className="min-h-0 flex-1">
          <ScrollArea className="h-full" type="auto">
            <div className="px-5 py-4">
              <TabsContent value="all">{renderContent()}</TabsContent>
              <TabsContent value="zylara">{renderContent()}</TabsContent>
              <TabsContent value="external">{renderContent()}</TabsContent>
              <TabsContent value="bundled">{renderContent()}</TabsContent>
            </div>
          </ScrollArea>
        </div>
      </Tabs>

      {previewSkill ? (
        <SkillPreviewDialog skill={previewSkill} onClose={() => setPreviewSkill(null)} />
      ) : null}
    </section>
  );
}

export default SkillsView;
