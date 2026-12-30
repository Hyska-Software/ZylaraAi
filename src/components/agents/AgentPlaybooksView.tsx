import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Play, Plus, Route, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IconButton,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import { AgentDialogBody } from './AgentDialogBody';
import { AgentIconTile } from './AgentSurfaces';
import type { AgentPlaybook, AgentPlaybookRun, AgentPlaybookStep } from '@/lib/types';

function parseSteps(text: string): AgentPlaybookStep[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line, index) => ({
      id: `step-${index + 1}`,
      prompt: line.startsWith('!') ? line.slice(1).trim() : line,
      gate: line.startsWith('!'),
    }));
}

/** Playbooks are hosted in the routines page; runs appear as ordinary tasks. */
export function AgentPlaybooksView({ agentId }: { agentId: string | null }) {
  const { t } = useTranslation('agents');
  const [playbooks, setPlaybooks] = useState<AgentPlaybook[]>([]);
  const [runs, setRuns] = useState<AgentPlaybookRun[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [stepsText, setStepsText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!agentId) {
      setPlaybooks([]);
      setRuns([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [nextPlaybooks, nextRuns] = await Promise.all([
        api.listAgentPlaybooks(agentId),
        api.listAgentPlaybookRuns(null, 30),
      ]);
      setPlaybooks(nextPlaybooks);
      setRuns(nextRuns.filter((run) => run.ownerAgentId === agentId));
    } catch (caught) {
      setError(String(caught));
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    void load();
    const reload = () => void load();
    window.addEventListener('zylara:agent-playbook-run', reload);
    return () => window.removeEventListener('zylara:agent-playbook-run', reload);
  }, [load]);

  const runsByPlaybook = useMemo(() => {
    const map = new Map<string, AgentPlaybookRun[]>();
    for (const run of runs) {
      const list = map.get(run.playbookId) ?? [];
      list.push(run);
      map.set(run.playbookId, list);
    }
    return map;
  }, [runs]);

  const save = async () => {
    if (!agentId || busy) return;
    const steps = parseSteps(stepsText);
    if (!title.trim() || steps.length === 0) {
      setError(t('playbooks.validation'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.createAgentPlaybook(agentId, {
        title: title.trim(),
        description: description.trim(),
        stepsJson: JSON.stringify(steps),
      });
      setTitle('');
      setDescription('');
      setStepsText('');
      setEditorOpen(false);
      toast.success(t('playbooks.created'));
      await load();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  const start = async (id: string) => {
    setBusy(true);
    try {
      await api.startAgentPlaybook(id);
      toast.success(t('playbooks.started'));
      await load();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await api.deleteAgentPlaybook(id);
      await load();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={t('playbooks.title')}
      className="ui-card overflow-hidden rounded-2xl bg-surface"
    >
      <header className="flex flex-wrap items-start gap-3 px-4 pb-3.5 pt-4 sm:px-5">
        <AgentIconTile icon={Route} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[13px] font-semibold tracking-tight text-foreground">
            {t('playbooks.title')}
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
            {t('playbooks.description')}
          </p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={!agentId || busy}
          onClick={() => setEditorOpen(true)}
        >
          <Plus aria-hidden="true" className="mr-1.5 size-3.5" />
          {t('playbooks.new')}
        </Button>
      </header>

      <div className="space-y-3 border-t border-border/60 px-4 pb-4 pt-4 sm:px-5">
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-danger-soft/70 px-3 py-2 text-[11px] leading-relaxed text-danger ring-1 ring-inset ring-danger/20"
          >
            {error}
          </p>
        ) : null}
        {!agentId ? (
          <p className="rounded-xl bg-surface/60 px-3 py-2 text-[11px] text-foreground-muted">
            {t('playbooks.selectAgent')}
          </p>
        ) : null}
        {loading ? (
          <p
            role="status"
            className="flex items-center gap-2 text-[11px] text-foreground-muted"
          >
            <Spinner size="xs" />
            {t('playbooks.loading')}
          </p>
        ) : null}
        {agentId && !loading && !error && playbooks.length === 0 ? (
          <p className="rounded-xl bg-surface/60 px-4 py-6 text-center text-[12px] text-foreground-muted">
            {t('playbooks.empty')}
          </p>
        ) : null}

        {playbooks.length > 0 ? (
          <ul className="space-y-2">
            {playbooks.map((playbook) => {
              const steps: AgentPlaybookStep[] = JSON.parse(playbook.stepsJson || '[]');
              const lastRun = runsByPlaybook.get(playbook.id)?.[0];
              return (
                <li
                  key={playbook.id}
                  className="flex flex-wrap items-center gap-2 rounded-xl bg-surface/60 px-3 py-2.5 transition-colors hover:bg-surface-hover/60"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground">
                      {playbook.title}
                    </p>
                    <p className="truncate text-[11px] text-foreground-muted">
                      {t('playbooks.stepCount', { count: steps.length })}
                      {lastRun
                        ? ` · ${lastRun.status} (${lastRun.currentStep}/${steps.length})`
                        : ''}
                    </p>
                  </div>
                  {lastRun ? <Badge tone="accent">{lastRun.status}</Badge> : null}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void start(playbook.id)}
                  >
                    <Play aria-hidden="true" className="mr-1 size-3.5" />
                    {t('playbooks.run')}
                  </Button>
                  <IconButton
                    label={t('common:actions.delete')}
                    size="sm"
                    disabled={busy}
                    className="hover:text-danger"
                    onClick={() => void remove(playbook.id)}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent size="lg">
          <DialogHeader className="pb-4 pr-12">
            <DialogTitle>{t('playbooks.new')}</DialogTitle>
            <DialogDescription>{t('playbooks.editorDescription')}</DialogDescription>
          </DialogHeader>
          <AgentDialogBody className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="playbook-title">{t('playbooks.titleLabel')}</Label>
              <Input
                id="playbook-title"
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="playbook-description">{t('playbooks.descriptionLabel')}</Label>
              <Input
                id="playbook-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="playbook-steps">{t('playbooks.stepsLabel')}</Label>
              <Textarea
                id="playbook-steps"
                aria-describedby="playbook-steps-hint"
                value={stepsText}
                onChange={(event) => setStepsText(event.target.value)}
                placeholder={t('playbooks.stepsPlaceholder')}
                rows={6}
                className="min-h-36 resize-y"
              />
              <p id="playbook-steps-hint" className="text-[11px] text-foreground-muted">
                {t('playbooks.stepsHint')}
              </p>
              <Select
                value="hint"
                onValueChange={(value) => {
                  if (value === 'gate') {
                    setStepsText((current) => `${current}${current.endsWith('\n') || !current ? '' : '\n'}!`);
                  }
                }}
              >
                <SelectTrigger aria-label={t('playbooks.gateHint')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hint">{t('playbooks.gateHint')}</SelectItem>
                  <SelectItem value="gate">{t('playbooks.addGate')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {error ? <p role="alert" className="text-[11px] text-danger">{error}</p> : null}
          </AgentDialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditorOpen(false)} disabled={busy}>
              {t('playbooks.cancel')}
            </Button>
            <Button variant="primary" onClick={() => void save()} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
              {t('playbooks.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
