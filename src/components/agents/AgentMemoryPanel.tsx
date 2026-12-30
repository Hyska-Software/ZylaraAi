import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  AlertCircle,
  Brain,
  Loader2,
  Lock,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';

import { AgentConfirmDialog } from './AgentConfirmDialog';
import { AgentEmptyState, AgentIconTile, AgentSkeleton } from './AgentSurfaces';
import {
  Button,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import type { AgentMemory, AgentMemoryKind, AgentSharedMemory } from '@/lib/types';
import { cn } from '@/lib/utils';

const KIND_OPTIONS: AgentMemoryKind[] = ['fact', 'preference', 'procedure', 'note'];

const KIND_TONE: Record<AgentMemoryKind, string> = {
  fact: 'bg-accent-soft text-accent',
  preference: 'bg-success-soft text-success',
  procedure: 'bg-warning-soft text-warning',
  note: 'bg-surface-hover text-foreground-muted',
};

type Translate = TFunction<'agents'>;

function kindLabel(kind: AgentMemoryKind, t: Translate): string {
  switch (kind) {
    case 'preference':
      return t('memory.kinds.preference');
    case 'procedure':
      return t('memory.kinds.procedure');
    case 'note':
      return t('memory.kinds.note');
    case 'fact':
    default:
      return t('memory.kinds.fact');
  }
}

/**
 * Durable memory manager for one agent. Memories are shared by every
 * conversation of the persona; the harness injects them as a volatile context
 * block, never into the cached system prompt.
 */
export function AgentMemoryPanel({
  agentId,
  memoryEnabled,
  className,
  appearance = 'surfaces',
}: {
  agentId: string | null;
  memoryEnabled: boolean;
  className?: string;
  /** `classic` keeps the original compact chrome used by the right side panel. */
  appearance?: 'surfaces' | 'classic';
}) {
  const { t } = useTranslation('agents');
  const [memories, setMemories] = useState<AgentMemory[]>([]);
  const [shared, setShared] = useState<AgentSharedMemory[]>([]);
  const [tab, setTab] = useState<'private' | 'shared'>('private');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [draftKind, setDraftKind] = useState<AgentMemoryKind>('fact');
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<AgentMemoryKind | 'all'>('all');

  const visibleMemories = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return memories.filter(
      (memory) =>
        (kindFilter === 'all' || memory.kind === kindFilter) &&
        (!needle || memory.content.toLocaleLowerCase().includes(needle)),
    );
  }, [kindFilter, memories, search]);

  const load = useCallback(async () => {
    if (!agentId) {
      setMemories([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [privateMemories, sharedMemories] = await Promise.all([
        api.listAgentMemories(agentId),
        api.listSharedAgentMemories(),
      ]);
      setMemories(privateMemories);
      setShared(sharedMemories);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    void load();
  }, [load]);

  const add = async () => {
    if (!agentId) {
      toast.info(t('memory.saveAgentFirst'));
      return;
    }
    const content = draft.trim();
    if (!content) return;
    setSaving(true);
    try {
      const memory = await api.createAgentMemory(agentId, { kind: draftKind, content });
      setMemories((current) => [memory, ...current]);
      setDraft('');
      toast.success(t('memory.saved'));
    } catch (caught) {
      toast.error(t('memory.saveError'), { description: String(caught) });
    } finally {
      setSaving(false);
    }
  };

  const saveEdit = async (memory: AgentMemory) => {
    const content = editingText.trim();
    if (!content) return;
    try {
      const updated = await api.updateAgentMemory(memory.agentId, memory.id, {
        kind: memory.kind,
        content,
        pinned: memory.pinned,
      });
      setMemories((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setEditingId(null);
      setEditingText('');
    } catch (caught) {
      toast.error(t('memory.updateError'), { description: String(caught) });
    }
  };

  const togglePinned = async (memory: AgentMemory) => {
    try {
      const updated = await api.updateAgentMemory(memory.agentId, memory.id, {
        kind: memory.kind,
        content: memory.content,
        pinned: !memory.pinned,
      });
      setMemories((current) => current.map((item) => (item.id === updated.id ? updated : item)));
    } catch (caught) {
      toast.error(t('memory.pinError'), { description: String(caught) });
    }
  };

  const remove = async (memory: AgentMemory) => {
    try {
      await api.deleteAgentMemory(memory.agentId, memory.id);
      setMemories((current) => current.filter((item) => item.id !== memory.id));
    } catch (caught) {
      toast.error(t('memory.deleteError'), { description: String(caught) });
    }
  };

  const clearAll = async () => {
    if (!agentId || memories.length === 0) return;
    try {
      await api.clearAgentMemories(agentId);
      setMemories([]);
      toast.success(t('memory.cleared'));
    } catch (caught) {
      toast.error(t('memory.clearError'), { description: String(caught) });
    }
  };

  const removeShared = async (memory: AgentSharedMemory) => {
    try {
      await api.deleteSharedAgentMemory(memory.id);
      setShared((current) => current.filter((item) => item.id !== memory.id));
    } catch (caught) {
      toast.error(t('memory.sharedDeleteError'), {
        description: String(caught),
      });
    }
  };

  const classic = appearance === 'classic';

  if (!agentId) {
    if (classic) {
      return (
        <p className={cn('text-[12px] leading-relaxed text-foreground-muted', className)}>
          {t('memory.saveFirst')}
        </p>
      );
    }
    return (
      <div className={cn('@container space-y-3', className)}>
        <AgentEmptyState icon={Brain}>{t('memory.saveFirst')}</AgentEmptyState>
      </div>
    );
  }

  if (classic) {
    return (
      <div className={cn('@container space-y-3', className)}>
        <div className="flex gap-1 rounded-lg bg-surface p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'private'}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-[11px]',
              tab === 'private' ? 'bg-surface-active text-foreground' : 'text-foreground-muted',
            )}
            onClick={() => setTab('private')}
          >
            {t('memory.tabs.private')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shared'}
            className={cn(
              'flex-1 rounded-md px-2 py-1 text-[11px]',
              tab === 'shared' ? 'bg-surface-active text-foreground' : 'text-foreground-muted',
            )}
            onClick={() => setTab('shared')}
          >
            {t('memory.tabs.shared')}
          </button>
        </div>

        {tab === 'shared' ? (
          <div className="space-y-2">
            <p className="text-[12px] leading-relaxed text-foreground-muted">
              {t('memory.shared.description')}
            </p>
            {shared.length === 0 ? (
              <p className="rounded-xl bg-surface p-3 text-[12px] text-foreground-muted">
                {t('memory.shared.empty')}
              </p>
            ) : (
              shared.map((memory) => (
                <div
                  key={memory.id}
                  className="flex items-start gap-2 rounded-xl bg-surface p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] leading-relaxed text-foreground">{memory.content}</p>
                    <p className="mt-1 text-[10px] text-foreground-subtle">
                      {kindLabel(memory.kind, t)}{' '}
                      · {memory.sourceAgentName ?? t('memory.shared.removedAgent')}
                    </p>
                  </div>
                  <IconButton
                    label={t('memory.shared.deleteAria')}
                    size="sm"
                    variant="ghost"
                    onClick={() => void removeShared(memory)}
                  >
                    <Trash2 className="size-3.5" />
                  </IconButton>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 @min-[24rem]:flex-row @min-[24rem]:items-start @min-[24rem]:justify-between @min-[24rem]:gap-3">
              <p className="text-[12px] leading-relaxed text-foreground-muted">
                {memoryEnabled
                  ? t('memory.private.enabledNote')
                  : t('memory.private.disabledNote')}
              </p>
              {memories.length > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full text-danger @min-[24rem]:w-auto @min-[24rem]:shrink-0"
                  onClick={() => setClearConfirmOpen(true)}
                >
                  {t('memory.clear')}
                </Button>
              ) : null}
            </div>

            <div className="space-y-2 rounded-xl bg-surface p-3">
              <div className="flex flex-col gap-2 @min-[24rem]:flex-row @min-[24rem]:items-center">
                <Select
                  value={draftKind}
                  onValueChange={(value) => setDraftKind(value as AgentMemoryKind)}
                >
                  <SelectTrigger
                    size="sm"
                    aria-label={t('memory.kindAria')}
                    className="w-full min-w-0 @min-[24rem]:w-36"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {KIND_OPTIONS.map((kind) => (
                      <SelectItem key={kind} value={kind}>
                        {kindLabel(kind, t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  className="w-full @min-[24rem]:ml-auto @min-[24rem]:w-auto"
                  disabled={saving || !draft.trim()}
                  onClick={() => void add()}
                >
                  {saving ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <Plus className="mr-1.5 size-3.5" />
                  )}
                  {t('memory.add')}
                </Button>
              </div>
              <Textarea
                value={draft}
                rows={2}
                maxLength={4096}
                placeholder={t('memory.placeholder')}
                aria-label={t('memory.newAria')}
                className="min-h-16 resize-y text-[12px]"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void add();
                }}
              />
            </div>

            <div className="flex min-w-0 flex-col gap-2 @min-[24rem]:flex-row">
              <Input
                value={search}
                aria-label={t('memory.searchAria')}
                placeholder={t('memory.searchAria')}
                className="h-8 w-full min-w-0 text-[12px] @min-[24rem]:flex-1"
                onChange={(event) => setSearch(event.target.value)}
              />
              <Select
                value={kindFilter}
                onValueChange={(value) => setKindFilter(value as AgentMemoryKind | 'all')}
              >
                <SelectTrigger
                  size="sm"
                  aria-label={t('memory.filterKindAria')}
                  className="w-full min-w-0 @min-[24rem]:w-28"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('memory.filterAll')}</SelectItem>
                  {KIND_OPTIONS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {kindLabel(kind, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {loading ? (
              <p className="text-[12px] text-foreground-muted">{t('memory.loading')}</p>
            ) : error ? (
              <div className="text-[12px] text-foreground-muted">
                {t('memory.loadError')}
                <Button size="sm" variant="ghost" className="ml-2 px-0" onClick={() => void load()}>
                  {t('common:actions.retry')}
                </Button>
              </div>
            ) : memories.length === 0 ? (
              <p className="py-2 text-center text-[12px] text-foreground-subtle">
                {t('memory.empty')}
              </p>
            ) : visibleMemories.length === 0 ? (
              <p className="py-2 text-center text-[12px] text-foreground-subtle">
                {t('memory.noMatches')}
              </p>
            ) : (
              <ul className="space-y-1.5">
                {visibleMemories.map((memory) => (
                  <li key={memory.id} className="rounded-xl bg-surface p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent">
                        {kindLabel(memory.kind, t)}
                      </span>
                      <div className="min-w-0 flex-1">
                        {editingId === memory.id ? (
                          <div className="space-y-2">
                            <Textarea
                              value={editingText}
                              rows={2}
                              maxLength={4096}
                              className="min-h-16 resize-y text-[12px]"
                              onChange={(event) => setEditingText(event.target.value)}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditingId(null)}
                              >
                                {t('common:actions.cancel')}
                              </Button>
                              <Button size="sm" onClick={() => void saveEdit(memory)}>
                                {t('common:actions.save')}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(memory.id);
                              setEditingText(memory.content);
                            }}
                            className="ui-btn-capsule-hover block w-full whitespace-pre-wrap rounded-lg text-left text-[12px] leading-relaxed text-foreground"
                          >
                            {memory.content}
                          </button>
                        )}
                        {memory.sourceConversationId ? (
                          <p className="mt-1 text-[10px] text-foreground-subtle">
                            {t('memory.sourceLabel')}: {memory.sourceConversationId.slice(0, 8)}
                          </p>
                        ) : null}
                      </div>
                      <IconButton
                        label={memory.pinned ? t('memory.unpinAria') : t('memory.pinAria')}
                        size="sm"
                        variant="ghost"
                        onClick={() => void togglePinned(memory)}
                      >
                        {memory.pinned ? (
                          <PinOff className="size-3.5" />
                        ) : (
                          <Pin className="size-3.5" />
                        )}
                      </IconButton>
                      <IconButton
                        label={t('memory.deleteAria')}
                        size="sm"
                        variant="ghost"
                        onClick={() => void remove(memory)}
                      >
                        <Trash2 className="size-3.5" />
                      </IconButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {!memoryEnabled && memories.length > 0 ? (
              <p className="rounded-lg bg-surface-hover px-3 py-2 text-[11px] text-foreground-muted">
                {t('memory.disabledFootnote')}
              </p>
            ) : null}
          </>
        )}
        <AgentConfirmDialog
          open={clearConfirmOpen}
          title={t('memory.clearTitle')}
          description={t('memory.clearConfirm', { count: memories.length })}
          confirmLabel={t('common:actions.delete')}
          cancelLabel={t('common:actions.cancel')}
          tone="danger"
          onConfirm={() => void clearAll()}
          onOpenChange={setClearConfirmOpen}
        />
      </div>
    );
  }

  return (
    <div className={cn('@container space-y-3', className)}>
      <div
        className="agent-frame flex gap-1 rounded-xl bg-surface/60 p-1"
        role="tablist"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'private'}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
            tab === 'private'
              ? 'agent-frame-strong bg-accent-soft/60 text-accent'
              : 'text-foreground-muted hover:bg-surface-hover/60 hover:text-foreground',
          )}
          onClick={() => setTab('private')}
        >
          <Lock aria-hidden="true" className="size-3" />
          {t('memory.tabs.private')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'shared'}
          className={cn(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition-colors',
            tab === 'shared'
              ? 'agent-frame-strong bg-accent-soft/60 text-accent'
              : 'text-foreground-muted hover:bg-surface-hover/60 hover:text-foreground',
          )}
          onClick={() => setTab('shared')}
        >
          <Users aria-hidden="true" className="size-3" />
          {t('memory.tabs.shared')}
        </button>
      </div>

      {tab === 'shared' ? (
        <div className="space-y-2">
          <p className="agent-frame rounded-xl bg-surface/50 px-3 py-2 text-[12px] leading-relaxed text-foreground-muted">
            {t('memory.shared.description')}
          </p>
          {shared.length === 0 ? (
            <AgentEmptyState icon={Users}>{t('memory.shared.empty')}</AgentEmptyState>
          ) : (
            shared.map((memory) => (
              <div
                key={memory.id}
                className="agent-frame agent-reveal relative flex items-start gap-2.5 overflow-hidden rounded-xl bg-surface/60 p-2.5"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent/70"
                />
                <AgentIconTile icon={Users} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] leading-relaxed text-foreground">{memory.content}</p>
                  <p className="mt-1 text-[10px] text-foreground-subtle">
                    {kindLabel(memory.kind, t)}{' '}
                    · {memory.sourceAgentName ?? t('memory.shared.removedAgent')}
                  </p>
                </div>
                <IconButton
                  label={t('memory.shared.deleteAria')}
                  size="sm"
                  variant="ghost"
                  onClick={() => void removeShared(memory)}
                >
                  <Trash2 className="size-3.5" />
                </IconButton>
              </div>
            ))
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-2 @min-[24rem]:flex-row @min-[24rem]:items-center @min-[24rem]:justify-between @min-[24rem]:gap-3">
            <p className="flex items-start gap-2 text-[12px] leading-relaxed text-foreground-muted">
              <span
                aria-hidden="true"
                className={cn(
                  'mt-1.5 size-1.5 shrink-0 rounded-full',
                  memoryEnabled ? 'bg-success' : 'bg-foreground-subtle',
                )}
              />
              <span>
                {memoryEnabled ? t('memory.private.enabledNote') : t('memory.private.disabledNote')}
              </span>
            </p>
            {memories.length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                className="w-full text-danger @min-[24rem]:w-auto @min-[24rem]:shrink-0"
                onClick={() => setClearConfirmOpen(true)}
              >
                {t('memory.clear')}
              </Button>
            ) : null}
          </div>

          <div className="agent-frame relative overflow-hidden rounded-2xl bg-surface/50 p-3">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-5 top-0 h-px bg-linear-to-r from-transparent via-accent/40 to-transparent"
            />
            <Textarea
              value={draft}
              rows={2}
              maxLength={4096}
              placeholder={t('memory.placeholder')}
              aria-label={t('memory.newAria')}
              className="min-h-16 resize-y bg-background/50 text-[12px]"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void add();
              }}
            />
            <div className="mt-2 flex flex-col gap-2 @min-[24rem]:flex-row @min-[24rem]:items-center">
              <Select
                value={draftKind}
                onValueChange={(value) => setDraftKind(value as AgentMemoryKind)}
              >
                <SelectTrigger
                  size="sm"
                  aria-label={t('memory.kindAria')}
                  className="w-full min-w-0 @min-[24rem]:w-36"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KIND_OPTIONS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {kindLabel(kind, t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                className="w-full @min-[24rem]:ml-auto @min-[24rem]:w-auto"
                disabled={saving || !draft.trim()}
                onClick={() => void add()}
              >
                {saving ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                )}
                {t('memory.add')}
              </Button>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-2 @min-[24rem]:flex-row">
            <div className="relative min-w-0 @min-[24rem]:flex-1">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-foreground-subtle"
              />
              <Input
                value={search}
                aria-label={t('memory.searchAria')}
                placeholder={t('memory.searchAria')}
                className="h-8 w-full min-w-0 pl-8 text-[12px]"
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <Select
              value={kindFilter}
              onValueChange={(value) => setKindFilter(value as AgentMemoryKind | 'all')}
            >
              <SelectTrigger
                size="sm"
                aria-label={t('memory.filterKindAria')}
                className="w-full min-w-0 @min-[24rem]:w-28"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('memory.filterAll')}</SelectItem>
                {KIND_OPTIONS.map((kind) => (
                  <SelectItem key={kind} value={kind}>
                    {kindLabel(kind, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {loading ? (
            <div className="space-y-2">
              <p className="text-[12px] text-foreground-muted">{t('memory.loading')}</p>
              <AgentSkeleton rows={3} />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="agent-frame-strong flex flex-wrap items-center gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger"
            >
              <AlertCircle aria-hidden="true" className="size-3.5 shrink-0" />
              <span>
                {t('memory.loadError')}
                <Button size="sm" variant="ghost" className="ml-2 px-0" onClick={() => void load()}>
                  {t('common:actions.retry')}
                </Button>
              </span>
            </div>
          ) : memories.length === 0 ? (
            <AgentEmptyState icon={Brain}>{t('memory.empty')}</AgentEmptyState>
          ) : visibleMemories.length === 0 ? (
            <AgentEmptyState icon={Search}>{t('memory.noMatches')}</AgentEmptyState>
          ) : (
            <ul className="space-y-1.5">
              {visibleMemories.map((memory, index) => (
                <li
                  key={memory.id}
                  style={{ animationDelay: `${Math.min(index * 26, 200)}ms` }}
                  className={cn(
                    'agent-frame agent-reveal relative overflow-hidden rounded-xl bg-surface/60 p-3',
                    memory.pinned && 'agent-frame-strong',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute inset-y-2 left-0 w-0.5 rounded-full',
                      memory.pinned ? 'bg-accent' : 'bg-transparent',
                    )}
                  />
                  <div className="flex items-start gap-2.5">
                    <span
                      className={cn(
                        'mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium',
                        KIND_TONE[memory.kind],
                      )}
                    >
                      {kindLabel(memory.kind, t)}
                    </span>
                    <div className="min-w-0 flex-1">
                      {editingId === memory.id ? (
                        <div className="space-y-2">
                          <Textarea
                            value={editingText}
                            rows={2}
                            maxLength={4096}
                            className="min-h-16 resize-y text-[12px]"
                            onChange={(event) => setEditingText(event.target.value)}
                          />
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                              {t('common:actions.cancel')}
                            </Button>
                            <Button size="sm" onClick={() => void saveEdit(memory)}>
                              {t('common:actions.save')}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(memory.id);
                            setEditingText(memory.content);
                          }}
                          className="ui-btn-capsule-hover -mx-1 block w-full whitespace-pre-wrap rounded-lg px-1 py-0.5 text-left text-[12px] leading-relaxed text-foreground"
                        >
                          {memory.content}
                        </button>
                      )}
                      {memory.sourceConversationId ? (
                        <p className="mt-1 text-[10px] text-foreground-subtle">
                          {t('memory.sourceLabel')}: {memory.sourceConversationId.slice(0, 8)}
                        </p>
                      ) : null}
                    </div>
                    <IconButton
                      label={memory.pinned ? t('memory.unpinAria') : t('memory.pinAria')}
                      size="sm"
                      variant="ghost"
                      onClick={() => void togglePinned(memory)}
                    >
                      {memory.pinned ? (
                        <PinOff className="size-3.5" />
                      ) : (
                        <Pin className="size-3.5" />
                      )}
                    </IconButton>
                    <IconButton
                      label={t('memory.deleteAria')}
                      size="sm"
                      variant="ghost"
                      onClick={() => void remove(memory)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!memoryEnabled && memories.length > 0 ? (
            <p className="agent-frame rounded-xl bg-surface-hover/70 px-3 py-2 text-[11px] text-foreground-muted">
              {t('memory.disabledFootnote')}
            </p>
          ) : null}
        </>
      )}
      <AgentConfirmDialog
        open={clearConfirmOpen}
        title={t('memory.clearTitle')}
        description={t('memory.clearConfirm', { count: memories.length })}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        tone="danger"
        onConfirm={() => void clearAll()}
        onOpenChange={setClearConfirmOpen}
      />
    </div>
  );
}
