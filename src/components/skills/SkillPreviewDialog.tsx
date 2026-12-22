import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, BookOpen } from 'lucide-react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/i18n/format';
import type { SkillContent, SkillSummary, SkillVersion } from '@/lib/types';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  SegmentedControl,
  Spinner,
} from '@/components/ui';
import type { AgentTone } from '@/components/agents/AgentSurfaces';
import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { Markdown } from '@/components/chat/Markdown';
import { CodeBlock } from '@/components/genui';
import { localizedSkillMeta, skillSourceMeta } from './sources';

type PreviewMode = 'document' | 'code';

/** File name of the skill body shown as the raw-code title (technical token). */
const SKILL_FILE_NAME = 'SKILL.md';

type PreviewState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; content: SkillContent };

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface SkillPreviewDialogProps {
  /** Skill selected in the list. The dialog is mounted only while one is selected. */
  skill: SkillSummary;
  /** Called on Esc, overlay click or the header X. */
  onClose: () => void;
}

/**
 * Read-only preview of a skill's `SKILL.md` body (FILES §7.4), fetched on demand
 * from `get_skill_content`. The document uses the exact chat Markdown pipeline
 * (GFM + KaTeX + `.zylara-prose`); the "Código" tab shows the raw Markdown in a
 * `CodeBlock`. The frontmatter is stripped by the backend and never displayed.
 */
export function SkillPreviewDialog({ skill, onClose }: SkillPreviewDialogProps) {
  const { t } = useTranslation('library');
  const meta = skillSourceMeta(skill.source);
  const display = localizedSkillMeta(skill);
  const viewOptions = [
    { value: 'document', label: t('library:skills.preview.document') },
    { value: 'code', label: t('library:skills.preview.code') },
  ];
  const [state, setState] = useState<PreviewState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<PreviewMode>('document');
  const [versions, setVersions] = useState<SkillVersion[]>([]);

  useEffect(() => {
    if (skill.source !== 'user') {
      setVersions([]);
      return;
    }
    let cancelled = false;
    api
      .listSkillVersions(skill.name)
      .then((list) => {
        if (!cancelled) setVersions(list);
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [skill.name, skill.source]);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    api
      .getSkillContent(skill.name)
      .then((content) => {
        if (!cancelled) setState({ status: 'ready', content });
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', message: describeError(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [skill.name, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  };

  const content = state.status === 'ready' ? state.content.content : '';
  const empty = state.status === 'ready' && !content.trim();
  const showToolbar = state.status === 'ready' && !empty;
  const iconTone: AgentTone =
    meta.tone === 'accent' ||
    meta.tone === 'success' ||
    meta.tone === 'warning' ||
    meta.tone === 'danger'
      ? meta.tone
      : 'neutral';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent size="2xl" className="gap-0">
        <DialogHeader className="gap-2.5 pr-12">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={meta.icon} tone={iconTone} size="md" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <DialogTitle className="font-mono text-[16px] leading-6">
                  {display.name}
                </DialogTitle>
                <Badge tone={meta.tone}>{meta.label}</Badge>
                {!skill.enabled ? (
                  <Badge tone="muted">{t('library:skills.preview.disabledBadge')}</Badge>
                ) : null}
              </div>
              <DialogDescription>{display.description}</DialogDescription>
            </div>
          </div>
          {versions.length > 0 ? (
            <details className="ui-info-card rounded-2xl bg-surface/80 px-3 py-2 text-[11px] text-foreground-muted">
              <summary className="cursor-pointer select-none font-medium text-foreground">
                {t('library:skills.preview.history', { count: versions.length })}
              </summary>
              <ul className="mt-1.5 space-y-1 font-mono text-[10px]">
                {versions.slice(0, 10).map((version) => (
                  <li key={version.file} className="truncate">
                    {version.file} · {formatDateTime(version.savedAt)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </DialogHeader>

        {showToolbar ? (
          <div className="flex shrink-0 items-center justify-between gap-3 border-y border-border/70 bg-surface/60 px-6 py-2">
            <SegmentedControl
              size="sm"
              ariaLabel={t('library:skills.preview.viewAria')}
              options={viewOptions}
              value={mode}
              onChange={(value) => setMode(value === 'code' ? 'code' : 'document')}
            />
          </div>
        ) : null}

        <div
          role="region"
          aria-label={t('library:skills.preview.contentAria', { name: skill.name })}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {state.status === 'loading' ? (
            <div
              role="status"
              className="ui-info-card mx-6 my-6 flex min-h-[240px] flex-col items-center justify-center gap-2.5 rounded-2xl bg-surface/80 px-6 py-8"
            >
              <Spinner size="md" className="text-accent" />
              <span className="text-xs text-foreground-muted">
                {t('library:skills.preview.loading')}
              </span>
            </div>
          ) : null}

          {state.status === 'error' ? (
            <div
              role="alert"
              className="ui-info-card mx-6 my-6 flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-2xl bg-surface/80 px-6 py-8 text-center"
            >
              <AgentIconTile icon={AlertTriangle} tone="danger" size="lg" />
              <p className="text-[13px] font-medium text-foreground">
                {t('library:skills.preview.loadErrorTitle')}
              </p>
              <p className="max-w-md text-xs leading-relaxed text-foreground-muted">
                {state.message}
              </p>
              <Button size="sm" variant="secondary" onClick={retry}>
                {t('library:skills.preview.retry')}
              </Button>
            </div>
          ) : null}

          {empty ? (
            <div className="ui-info-card mx-6 my-6 flex min-h-[240px] flex-col items-center justify-center gap-2.5 rounded-2xl bg-surface/80 px-6 py-8 text-center">
              <AgentIconTile icon={BookOpen} tone="neutral" size="lg" />
              <p className="text-[13px] leading-relaxed text-foreground-muted">
                {t('library:skills.preview.empty')}
              </p>
            </div>
          ) : null}

          {state.status === 'ready' && !empty && mode === 'document' ? (
            <div className="px-6 py-4">
              <Markdown content={content} />
            </div>
          ) : null}

          {state.status === 'ready' && !empty && mode === 'code' ? (
            <div className="p-3">
              <CodeBlock
                code={content}
                language="markdown"
                title={SKILL_FILE_NAME}
                showLineNumbers
                wrap={false}
              />
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
