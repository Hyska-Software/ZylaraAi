import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { AgentDialogBody } from './AgentDialogBody';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from '@/components/ui';
import { api } from '@/lib/api';
import { ROUTINE_ALL_DAYS, ROUTINE_WEEKDAYS } from '@/lib/routineCalendar';
import type { Agent, AgentRoutine, AgentRoutineInput } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface AgentRoutineEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: Agent[];
  routine?: AgentRoutine | null;
  initialAgentId?: string | null;
  onSaved: (routine: AgentRoutine) => void;
}

function emptyInput(): AgentRoutineInput {
  return {
    title: '',
    prompt: '',
    scheduleKind: 'interval',
    intervalMinutes: 60,
    hour: 9,
    minute: 0,
    daysOfWeek: ROUTINE_ALL_DAYS,
    enabled: true,
    triggerKind: 'schedule',
    eventKind: '',
    eventFilterJson: '{}',
  };
}

function inputFrom(routine: AgentRoutine): AgentRoutineInput {
  return {
    title: routine.title,
    prompt: routine.prompt,
    scheduleKind: routine.scheduleKind,
    intervalMinutes: routine.intervalMinutes || 60,
    hour: routine.hour,
    minute: routine.minute,
    daysOfWeek: routine.daysOfWeek,
    enabled: routine.enabled,
    triggerKind: routine.triggerKind,
    eventKind: routine.eventKind,
    eventFilterJson: routine.eventFilterJson || '{}',
  };
}

/**
 * Create/edit form shared by the routines page and the agent side panel. The
 * owner of an existing routine is immutable; creating can target any active
 * agent.
 */
export function AgentRoutineEditorDialog({
  open,
  onOpenChange,
  agents,
  routine = null,
  initialAgentId = null,
  onSaved,
}: AgentRoutineEditorDialogProps) {
  const { t } = useTranslation('agents');
  const [agentId, setAgentId] = useState('');
  const [form, setForm] = useState<AgentRoutineInput>(emptyInput);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (routine) {
      setAgentId(routine.agentId);
      setForm(inputFrom(routine));
    } else {
      const preferred =
        agents.find(
          (agent) => agent.id === initialAgentId && agent.archivedAt === null,
        ) ?? agents.find((agent) => agent.archivedAt === null);
      setAgentId(preferred?.id ?? '');
      setForm(emptyInput());
    }
    setError(null);
    // `agents` is intentionally not a dependency: the panel recreates `[agent]`
    // every render and resetting here would erase the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, routine?.id, initialAgentId]);

  const toggleDay = (bit: number) => {
    setForm((current) => ({ ...current, daysOfWeek: current.daysOfWeek ^ bit }));
  };

  const save = async () => {
    const title = form.title.trim();
    const prompt = form.prompt.trim();
    if (!agentId) {
      setError(t('routineEditor.errors.agent'));
      return;
    }
    if (!title) {
      setError(t('routineEditor.errors.title'));
      return;
    }
    if (!prompt) {
      setError(t('routineEditor.errors.prompt'));
      return;
    }
    if (form.triggerKind === 'event' && !form.eventKind) {
      setError(t('routineEditor.errors.event'));
      return;
    }
    if (
      form.triggerKind === 'schedule' &&
      form.scheduleKind === 'daily' &&
      form.daysOfWeek === 0
    ) {
      setError(t('routineEditor.errors.days'));
      return;
    }

    const payload: AgentRoutineInput = { ...form, title, prompt };
    setSaving(true);
    setError(null);
    try {
      const saved = routine
        ? await api.updateAgentRoutine(routine.id, payload)
        : await api.createAgentRoutine(agentId, payload);
      toast.success(routine ? t('routineEditor.updated') : t('routineEditor.created'), {
        description: saved.title,
      });
      onSaved(saved);
      onOpenChange(false);
    } catch (caught) {
      toast.error(t('routineEditor.saveError'), {
        description: String(caught),
      });
    } finally {
      setSaving(false);
    }
  };

  const daily = form.triggerKind === 'schedule' && form.scheduleKind === 'daily';
  const ownerMissing = routine ? !agents.some((agent) => agent.id === routine.agentId) : false;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader className="pb-4 pr-12">
          <DialogTitle>{routine ? t('routineEditor.editTitle') : t('routineEditor.newTitle')}</DialogTitle>
          <DialogDescription>
            {t('routineEditor.description')}
          </DialogDescription>
        </DialogHeader>

        <AgentDialogBody className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="routine-agent">{t('routineEditor.agent')}</Label>
            <Select
              value={agentId}
              onValueChange={(value) => setAgentId(value)}
              disabled={Boolean(routine)}
            >
              <SelectTrigger id="routine-agent">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {!routine ? (
                  <SelectItem value="" disabled>
                    {t('routineEditor.selectAgent')}
                  </SelectItem>
                ) : null}
                {agents.map((agent) => (
                  <SelectItem
                    key={agent.id}
                    value={agent.id}
                    disabled={!routine && agent.archivedAt !== null}
                  >
                    {agent.archivedAt !== null
                      ? t('routineEditor.archivedAgent', { name: agent.name })
                      : agent.name}
                  </SelectItem>
                ))}
                {ownerMissing && routine ? (
                  <SelectItem value={routine.agentId}>{routine.agentId}</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="routine-title">{t('routineEditor.title')}</Label>
            <Input
              id="routine-title"
              value={form.title}
              maxLength={80}
              autoFocus
              placeholder={t('routineEditor.titlePlaceholder')}
              onChange={(event) =>
                setForm((current) => ({ ...current, title: event.target.value }))
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="routine-prompt">{t('routineEditor.prompt')}</Label>
            <Textarea
              id="routine-prompt"
              value={form.prompt}
              rows={4}
              maxLength={8192}
              className="min-h-24 resize-y text-[12px]"
              placeholder={t('routineEditor.promptPlaceholder')}
              onChange={(event) =>
                setForm((current) => ({ ...current, prompt: event.target.value }))
              }
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="routine-trigger">{t('routineEditor.trigger')}</Label>
              <Select
                value={form.triggerKind}
                onValueChange={(value) => {
                  const triggerKind = value as AgentRoutineInput['triggerKind'];
                  setForm((current) => ({
                    ...current,
                    triggerKind,
                    eventKind:
                      triggerKind === 'event'
                        ? current.eventKind || 'channel.message'
                        : '',
                  }));
                }}
              >
                <SelectTrigger id="routine-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="schedule">{t('routineEditor.scheduled')}</SelectItem>
                  <SelectItem value="event">{t('routineEditor.byEvent')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {form.triggerKind === 'schedule' ? (
              <div className="space-y-1.5">
                <Label htmlFor="routine-kind">{t('routineEditor.frequency')}</Label>
                <Select
                  value={form.scheduleKind}
                  onValueChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      scheduleKind: value as AgentRoutineInput['scheduleKind'],
                    }))
                  }
                >
                  <SelectTrigger id="routine-kind">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="interval">{t('routineEditor.intervalOption')}</SelectItem>
                    <SelectItem value="daily">{t('routineEditor.dailyOption')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="routine-event">{t('routineEditor.event')}</Label>
                <Select
                  value={form.eventKind}
                  onValueChange={(value) =>
                    setForm((current) => ({
                      ...current,
                      eventKind: value as AgentRoutineInput['eventKind'],
                    }))
                  }
                >
                  <SelectTrigger id="routine-event">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="channel.message">
                      {t('routineEditor.eventChannelMessage')}
                    </SelectItem>
                    <SelectItem value="task.status">{t('routineEditor.eventTaskStatus')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {form.triggerKind === 'schedule' && form.scheduleKind === 'interval' ? (
              <div className="space-y-1.5">
                <Label htmlFor="routine-interval">{t('routineEditor.interval')}</Label>
                <Input
                  id="routine-interval"
                  type="number"
                  min={5}
                  max={10080}
                  value={form.intervalMinutes}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      intervalMinutes: Number(event.target.value) || 60,
                    }))
                  }
                />
              </div>
            ) : null}

            {daily ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label>{t('routineEditor.time')}</Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    aria-label={t('routineEditor.hourAria')}
                    type="number"
                    min={0}
                    max={23}
                    value={form.hour}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        hour: Math.max(
                          0,
                          Math.min(23, Number(event.target.value) || 0),
                        ),
                      }))
                    }
                  />
                  <span className="text-foreground-subtle">:</span>
                  <Input
                    aria-label={t('routineEditor.minuteAria')}
                    type="number"
                    min={0}
                    max={59}
                    value={form.minute}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        minute: Math.max(
                          0,
                          Math.min(59, Number(event.target.value) || 0),
                        ),
                      }))
                    }
                  />
                </div>
              </div>
            ) : null}

            {form.triggerKind === 'event' ? (
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="routine-filter">{t('routineEditor.filter')}</Label>
                <Input
                  id="routine-filter"
                  value={form.eventFilterJson}
                  placeholder='{"channelId":"..."}'
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      eventFilterJson: event.target.value,
                    }))
                  }
                />
              </div>
            ) : null}
          </div>

          {daily ? (
            <div className="space-y-1.5">
              <Label>{t('routineEditor.weekdays')}</Label>
              <div role="group" aria-label={t('routineEditor.weekdays')} className="flex flex-wrap gap-1">
                {ROUTINE_WEEKDAYS.map((day) => {
                  const active = (form.daysOfWeek & day.bit) !== 0;
                  return (
                    <button
                      key={day.bit}
                      type="button"
                      aria-label={day.long}
                      aria-pressed={active}
                      onClick={() => toggleDay(day.bit)}
                      className={cn(
                        'ui-btn-capsule-hover h-7 rounded-lg px-2 text-[11px] font-medium',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                        active ? 'bg-accent-soft text-accent' : 'text-foreground-muted',
                      )}
                    >
                      {day.short}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <Switch
            checked={form.enabled}
            onCheckedChange={(checked) =>
              setForm((current) => ({ ...current, enabled: checked }))
            }
            label={t('routineEditor.active')}
            description={t('routineEditor.activeDescription')}
          />

          {error ? (
            <p role="alert" className="text-[11px] text-danger">
              {error}
            </p>
          ) : null}

          <p className="text-[10px] leading-relaxed text-foreground-subtle">
            {t('routineEditor.footnote')}
          </p>
        </AgentDialogBody>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('common:actions.cancel')}
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
            {routine ? t('routineEditor.save') : t('routineEditor.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
