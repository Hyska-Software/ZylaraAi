import { useEffect, useId, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { AlertTriangle, BookOpen, Eye, FolderOpen, Lock, RefreshCw, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import type { SkillSummary } from '@/lib/types';
import { useAppStore, useUiStore } from '@/lib/store';
import {
  Badge,
  Button,
  IconButton,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import {
  CatalogBody,
  CatalogEmptyState,
  CatalogGrid,
  CatalogNotice,
  CatalogPage,
  CatalogSearchRow,
  CatalogSection,
  CatalogTile,
} from '@/components/layout/CatalogPage';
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
    <CatalogTile
      aria-busy={busy || undefined}
      glyph={
        <span
          className={
            meta.external
              ? 'flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-active text-foreground-muted'
              : 'flex size-8 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent'
          }
        >
          <SourceIcon aria-hidden="true" className="size-4" />
        </span>
      }
      title={display.name}
      description={display.description}
      badge={
        <>
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {!skill.enabled ? (
            <Badge tone="muted">{t('library:skills.view.disabledBadge')}</Badge>
          ) : null}
        </>
      }
      meta={
        <>
          <span>{meta.groupLabel}</span>
          {display.name !== skill.name ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{skill.name}</span>
            </>
          ) : null}
        </>
      }
      onOpen={() => onPreview(skill)}
      trailing={
        askingDelete ? (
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
        )
      }
    />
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
    <CatalogSection
      id={headingId}
      title={meta.groupLabel}
      count={<Badge tone="muted">{skills.length}</Badge>}
      headingExtra={
        <>
          <GroupIcon aria-hidden="true" className="size-4 text-foreground-subtle" />
          {meta.external ? (
            <Badge tone="outline">
              <Lock aria-hidden="true" className="size-2.5" />
              {t('library:skills.view.readOnly')}
            </Badge>
          ) : null}
        </>
      }
    >
      <CatalogGrid>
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
      </CatalogGrid>
    </CatalogSection>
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
        <CatalogEmptyState
          icon={
            <Spinner size="md" className="text-accent" label={t('library:skills.view.loadingLabel')} />
          }
          title={t('library:skills.view.loading')}
        />
      );
    }

    if (state.status === 'error') {
      return (
        <CatalogEmptyState
          icon={<AlertTriangle aria-hidden="true" className="size-6 text-danger" />}
          title={t('library:skills.view.loadErrorTitle')}
          body={state.message}
          action={
            <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>
              {t('library:skills.view.retry')}
            </Button>
          }
        />
      );
    }

    if (!skills.length) {
      return (
        <CatalogEmptyState
          icon={<BookOpen aria-hidden="true" className="size-6 text-foreground-subtle" />}
          title={t('library:skills.view.emptyTitle')}
          body={
            <Trans
              ns="library"
              i18nKey="skills.view.emptyDescription"
              values={{ file: 'SKILL.md' }}
              components={{ code: <code className="font-mono" /> }}
            />
          }
          action={
            <Button
              size="sm"
              variant="secondary"
              loading={openingFolder}
              onClick={() => void openSkillsFolder()}
            >
              <FolderOpen aria-hidden="true" className="size-3.5" />
              {t('library:skills.view.openFolder')}
            </Button>
          }
        />
      );
    }

    if (!filteredSkills.length) {
      return (
        <CatalogEmptyState
          icon={<Search aria-hidden="true" className="size-6 text-foreground-subtle" />}
          title={t('library:skills.view.filteredEmptyTitle')}
          body={t('library:skills.view.filteredEmptyBody')}
          action={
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
          }
        />
      );
    }

    return (
      <div className="flex flex-col gap-5">
        {hasDisabled ? (
          <CatalogNotice tone="warning">{t('library:skills.view.disabledNote')}</CatalogNotice>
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

        <CatalogNotice>
          <BookOpen aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-foreground-subtle" />
          <span className="flex-1">
            <Trans
              ns="library"
              i18nKey="skills.view.createNote"
              values={{ path: 'skills/<name>/SKILL.md' }}
              components={{ code: <code className="font-mono text-foreground" /> }}
            />
          </span>
        </CatalogNotice>
      </div>
    );
  };

  return (
    <CatalogPage
      label={t('library:skills.view.aria')}
      icon={<BookOpen aria-hidden="true" className="size-4 shrink-0 text-accent" strokeWidth={2} />}
      title={t('library:skills.view.title')}
      count={skills.length}
      backLabel={backLabel ?? t('library:skills.view.back')}
      onBack={handleBack}
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={openingFolder}
          leftIcon={<FolderOpen className="size-3.5" />}
          onClick={() => void openSkillsFolder()}
        >
          {t('library:skills.view.openFolder')}
        </Button>
      }
    >
      <CatalogBody contentClassName="gap-4">
        <div className="flex flex-col gap-3">
          <p className="text-[12px] leading-relaxed text-foreground-muted">
            {t('library:skills.view.description')}
          </p>
          <CatalogSearchRow
            value={query}
            onChange={setQuery}
            label={t('library:skills.view.searchPlaceholder')}
            trailing={
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('library:skills.view.refreshAria')}
                title={t('library:skills.view.refresh')}
                onClick={() => setAttempt((value) => value + 1)}
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
              </Button>
            }
          />
        </div>

        {state.status === 'ready' && hasExternal ? (
          <div
            role="note"
            aria-label={t('library:skills.view.tabs.external')}
            className="flex items-start gap-2 rounded-lg bg-accent-soft/40 px-4 py-3 text-[11px] text-accent"
          >
            <Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <p className="min-w-0 flex-1 leading-relaxed">{t('library:skills.view.externalNote')}</p>
          </div>
        ) : null}

        <Tabs
          value={tab}
          onValueChange={(value) => setTab(value as SkillTab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="w-fit shrink-0">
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
            <TabsContent value="all">{renderContent()}</TabsContent>
            <TabsContent value="zylara">{renderContent()}</TabsContent>
            <TabsContent value="external">{renderContent()}</TabsContent>
            <TabsContent value="bundled">{renderContent()}</TabsContent>
          </div>
        </Tabs>
      </CatalogBody>

      {previewSkill ? (
        <SkillPreviewDialog skill={previewSkill} onClose={() => setPreviewSkill(null)} />
      ) : null}
    </CatalogPage>
  );
}

export default SkillsView;
