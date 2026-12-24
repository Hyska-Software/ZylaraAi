import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  asStringArray,
  propArray,
  propBool,
  propNumber,
  propObjectArray,
  propString,
  type GenUIValue,
} from '@/lib/genui';
import { Badge } from '@/components/ui';
import { badgeTone, isLiveStatus, type GenUITone } from '../genuiTone';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, uiText } from './GenUIMedia';
import { genUIIcon } from '../icons';

const TASK_ORDER = [
  'running',
  'waiting_input',
  'waiting_approval',
  'handoff_pending',
  'review',
  'accepted',
  'queued',
  'done',
  'failed',
  'cancelled',
  'declined',
];

/** Status label comes from the genui namespace; unknown values degrade to text. */
function StatusBadge({ group, status }: { group: string; status: string }) {
  const { t } = useTranslation('genui');
  const tone = badgeTone(status);
  const label = uiText(t(`agentSurfaces.${group}.${status}`, { defaultValue: status }));
  return (
    <Badge tone={tone} size="sm">
      {isLiveStatus(status) ? <span aria-hidden className="genui-live-dot" /> : null}
      {label}
    </Badge>
  );
}

function Meta({ children }: { children: ReactNode }) {
  return (
    <div className="genui-meta flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-foreground-subtle">
      {children}
    </div>
  );
}

function ToneRail({ tone }: { tone: GenUITone }) {
  return <span aria-hidden data-tone={tone} className="genui-tone-rail" />;
}

/* ------------------------------ agentActionCard -------------------------- */

export function GenUIAgentActionCard({ props, children }: GenUINodeProps) {
  const title = propString(props, 'title');
  if (!title) return null;
  const eyebrow = propString(props, 'eyebrow');
  const description = propString(props, 'description');
  const rawTone = propString(props, 'tone', 'neutral');
  const tone: Exclude<GenUITone, 'outline'> = [
    'neutral',
    'accent',
    'success',
    'warning',
    'danger',
  ].includes(rawTone)
    ? (rawTone as Exclude<GenUITone, 'outline'>)
    : 'neutral';
  const Icon = genUIIcon(propString(props, 'icon'));

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad relative flex min-w-0 flex-col gap-2.5"
      aria-label={title}
    >
      <ToneRail tone={tone} />
      <div className="flex min-w-0 items-start gap-2.5">
        {Icon ? (
          <span
            aria-hidden
            data-tone={tone}
            className="genui-marker-tile size-8 shrink-0"
          >
            <Icon className="size-4" strokeWidth={1.8} />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          {eyebrow ? (
            <p className="text-[10.5px] font-medium uppercase tracking-wide text-foreground-subtle">
              {eyebrow}
            </p>
          ) : null}
          <h4 className="min-w-0 break-words text-[13px] font-semibold leading-snug text-foreground">
            {title}
          </h4>
          {description ? (
            <p className="mt-0.5 min-w-0 break-words text-[11.5px] leading-relaxed text-foreground-muted">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {children ? <div className="flex min-w-0 flex-col gap-2">{children}</div> : null}
    </section>
  );
}

/* -------------------------------- taskCard ------------------------------- */

export function GenUITaskCard({ props, children }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  if (!title) return null;
  const status = propString(props, 'status', 'queued');
  const tone = badgeTone(status);
  const taskId = propString(props, 'taskId');
  const owner = propString(props, 'owner');
  const priority = propNumber(props, 'priority');
  const brief = propString(props, 'brief');
  const acceptance = propString(props, 'acceptance');
  const due = propString(props, 'due');

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad relative flex min-w-0 flex-col gap-2"
      aria-label={title}
    >
      <ToneRail tone={tone} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h4 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-foreground">{title}</h4>
        <StatusBadge group="taskStatus" status={status} />
      </div>
      {taskId ? <span className="font-mono text-[10.5px] text-foreground-subtle">{taskId}</span> : null}
      {brief ? <p className="text-[11.5px] leading-relaxed text-foreground-muted">{brief}</p> : null}
      {acceptance ? (
        <p className="text-[11px] leading-relaxed text-foreground-subtle">
          {uiText(t('agentSurfaces.labels.acceptance'))}: {acceptance}
        </p>
      ) : null}
      <Meta>
        {owner ? <span>{owner}</span> : null}
        {priority !== undefined ? (
          <span className="tabular-nums">{uiText(t('agentSurfaces.labels.priority'))}: {priority}</span>
        ) : null}
        {due ? <span>{due}</span> : null}
      </Meta>
      {children ? <div className="flex min-w-0 flex-col gap-2">{children}</div> : null}
    </section>
  );
}

/* -------------------------------- taskBoard ------------------------------ */

export function GenUITaskBoard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  const items = propObjectArray(props, 'items');
  if (!items.length) return null;

  const groups = new Map<string, Record<string, GenUIValue>[]>();
  for (const item of items) {
    const status = propString(item, 'status', 'queued');
    const bucket = groups.get(status) ?? [];
    bucket.push(item);
    groups.set(status, bucket);
  }
  const ordered = TASK_ORDER.filter((status) => groups.has(status));
  for (const status of groups.keys()) {
    if (!ordered.includes(status)) ordered.push(status);
  }
  const visible = ordered.slice(0, 6);

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2.5" aria-label={title || uiText(t('agentSurfaces.labels.board'))}>
      {title ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{title}</h4> : null}
      <div className="genui-grid min-w-0" data-columns={Math.min(3, Math.max(2, visible.length))} data-gap="sm">
        {visible.map((status) => {
          const tone = badgeTone(status);
          const bucket = groups.get(status) ?? [];
          return (
            <div
              key={status}
              data-tone={tone}
              className="genui-tile genui-reveal flex min-w-0 flex-col gap-1.5 p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <StatusBadge group="taskStatus" status={status} />
                <span className="text-[10.5px] tabular-nums text-foreground-subtle">{bucket.length}</span>
              </div>
              {bucket.map((item, index) => (
                <div key={index} className="flex min-w-0 flex-col gap-0.5 border-t border-border/60 pt-1.5">
                  <span className="min-w-0 truncate text-[11.5px] font-medium text-foreground">
                    {propString(item, 'title')}
                  </span>
                  {propString(item, 'owner') || propString(item, 'note') ? (
                    <span className="min-w-0 truncate text-[10.5px] text-foreground-muted">
                      {[propString(item, 'owner'), propString(item, 'note')].filter(Boolean).join(' · ')}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* ------------------------------- handoffCard ----------------------------- */

export function GenUIHandoffCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const from = propString(props, 'from');
  const to = propString(props, 'to');
  if (!from || !to) return null;
  const summary = propString(props, 'summary');
  const nextSteps = propString(props, 'nextSteps');
  const task = propString(props, 'task');
  const at = propString(props, 'at');
  const status = propString(props, 'status', 'pending');
  const tone = badgeTone(status);

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad relative flex min-w-0 flex-col gap-2"
      aria-label={from}
    >
      <ToneRail tone={tone} />
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px]">
        <span className="font-semibold text-foreground">{from}</span>
        <span aria-hidden className="text-accent">→</span>
        <span className="font-semibold text-foreground">{to}</span>
        <StatusBadge group="handoffStatus" status={status} />
      </div>
      {task ? <span className="font-mono text-[10.5px] text-foreground-subtle">{task}</span> : null}
      {summary ? <p className="text-[11.5px] leading-relaxed text-foreground-muted">{summary}</p> : null}
      {nextSteps ? (
        <p className="text-[11.5px] leading-relaxed text-foreground">
          <span className="font-medium text-foreground-muted">
            {uiText(t('agentSurfaces.labels.nextSteps'))}:{' '}
          </span>
          {nextSteps}
        </p>
      ) : null}
      {at ? <span className="text-[10.5px] text-foreground-subtle">{at}</span> : null}
    </section>
  );
}

/* ------------------------------- agentMessage ---------------------------- */

export function GenUIAgentMessage({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const from = propString(props, 'from');
  const content = propString(props, 'content');
  if (!from || !content) return null;
  const role = propString(props, 'role', 'agent');
  const channel = propString(props, 'channel');
  const at = propString(props, 'at');
  const mentionText = asStringArray(propArray(props, 'mentions'));

  return (
    <section
      className="genui-inset genui-reveal flex min-w-0 flex-col gap-1.5 border-l-2 border-accent/50 px-3 py-2.5"
      aria-label={from}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="text-[11.5px] font-semibold text-foreground">{from}</span>
        <Badge tone="outline" size="sm">
          {uiText(t(`agentSurfaces.role.${role}`, { defaultValue: role }))}
        </Badge>
        {channel ? <span className="text-[10.5px] text-foreground-subtle">#{channel}</span> : null}
        {at ? <span className="text-[10.5px] text-foreground-subtle">{at}</span> : null}
      </div>
      <p className="min-w-0 whitespace-pre-wrap text-[11.5px] leading-relaxed text-foreground">{content}</p>
      {mentionText.length ? (
        <span className="text-[10.5px] text-foreground-muted">
          {uiText(t('agentSurfaces.labels.mentions'))}: {mentionText.join(', ')}
        </span>
      ) : null}
    </section>
  );
}

/* -------------------------------- routineCard ---------------------------- */

export function GenUIRoutineCard({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const title = propString(props, 'title');
  if (!title) return null;
  const schedule = propString(props, 'schedule', 'daily');
  const trigger = propString(props, 'trigger', 'schedule');
  const enabled = propBool(props, 'enabled', true);
  const lastStatus = propString(props, 'lastStatus', 'never');
  const when = propString(props, 'when');
  const agent = propString(props, 'agent');
  const nextRun = propString(props, 'nextRun');
  const lastRun = propString(props, 'lastRun');
  const href = propString(props, 'href');
  const tone = badgeTone(lastStatus);

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad relative flex min-w-0 flex-col gap-2"
      aria-label={title}
    >
      <ToneRail tone={tone} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h4 className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-foreground">{title}</h4>
        <StatusBadge group="routineStatus" status={lastStatus} />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-foreground-muted">
        <Badge tone={enabled ? 'success' : 'outline'} size="sm">
          {uiText(t(enabled ? 'agentSurfaces.labels.enabled' : 'agentSurfaces.labels.disabled'))}
        </Badge>
        <span>{uiText(t(`agentSurfaces.schedule.${schedule}`, { defaultValue: schedule }))}</span>
        {when ? <span>· {when}</span> : null}
        {trigger !== 'schedule' ? (
          <span>· {uiText(t(`agentSurfaces.trigger.${trigger}`, { defaultValue: trigger }))}</span>
        ) : null}
      </div>
      <Meta>
        {agent ? <span>{agent}</span> : null}
        {lastRun ? <span>{uiText(t('agentSurfaces.labels.lastRun'))}: {lastRun}</span> : null}
        {nextRun ? <span>{uiText(t('agentSurfaces.labels.nextRun'))}: {nextRun}</span> : null}
      </Meta>
      {href ? (
        <ExternalButton
          href={href}
          label={uiText(t('agentSurfaces.labels.open'))}
          ariaLabel={uiText(t('media.openAria', { label: title }))}
          className="px-0"
        />
      ) : null}
    </section>
  );
}

/* -------------------------------- routineRuns ---------------------------- */

export function GenUIRoutineRuns({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const runs = propObjectArray(props, 'runs');
  if (!runs.length) return null;
  const routine = propString(props, 'routine');

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={routine || uiText(t('agentSurfaces.labels.runs'))}>
      {routine ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{routine}</h4> : null}
      <ul className="genui-inset genui-stagger flex min-w-0 flex-col divide-y divide-border/60 overflow-hidden">
        {runs.map((run, index) => (
          <li key={index} className="genui-reveal flex min-w-0 flex-wrap items-center gap-2 px-2.5 py-2">
            <StatusBadge group="runStatus" status={propString(run, 'status', 'queued')} />
            <span className="text-[10.5px] tabular-nums text-foreground-muted">{propString(run, 'at')}</span>
            <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">{propString(run, 'summary')}</span>
            {propString(run, 'duration') ? (
              <span className="text-[10.5px] tabular-nums text-foreground-subtle">{propString(run, 'duration')}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* --------------------------------- appCall ------------------------------- */

export function GenUIAppCall({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const app = propString(props, 'app');
  if (!app) return null;
  const tool = propString(props, 'tool');
  const status = propString(props, 'status', 'pending');
  const tone = badgeTone(status);
  const title = propString(props, 'title');
  const summary = propString(props, 'summary');
  const details = propObjectArray(props, 'details');
  const result = propString(props, 'result');
  const href = propString(props, 'href');
  const initial = app.trim().charAt(0).toUpperCase() || '?';

  return (
    <section
      data-tone={tone}
      className="genui-card genui-reveal genui-pad relative flex min-w-0 flex-col gap-2.5"
      aria-label={app}
    >
      <ToneRail tone={tone} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span
          aria-hidden
          data-tone="accent"
          className="genui-marker-tile size-7 text-[11px] font-semibold"
        >
          {initial}
        </span>
        <span className="text-[12.5px] font-semibold text-foreground">{app}</span>
        {tool ? <span className="font-mono text-[10.5px] text-foreground-muted">{tool}</span> : null}
        <span className="ml-auto"><StatusBadge group="appStatus" status={status} /></span>
      </div>
      {title ? <h4 className="min-w-0 text-[12px] font-medium text-foreground">{title}</h4> : null}
      {summary ? <p className="text-[11.5px] leading-relaxed text-foreground-muted">{summary}</p> : null}
      {details.length ? (
        <dl className="genui-inset grid min-w-0 grid-cols-[auto_1fr] gap-x-3 gap-y-1 p-2.5 text-[10.5px]">
          {details.map((detail, index) => (
            <div key={index} className="col-span-2 flex min-w-0 gap-2">
              <dt className="shrink-0 text-foreground-subtle">{propString(detail, 'label')}</dt>
              <dd className="min-w-0 break-words text-foreground-muted">{propString(detail, 'value')}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {result ? (
        <p className="genui-inset min-w-0 break-words px-2.5 py-2 text-[11px] text-foreground">{result}</p>
      ) : null}
      {href ? (
        <ExternalButton
          href={href}
          label={uiText(t('agentSurfaces.labels.open'))}
          ariaLabel={uiText(t('media.openAria', { label: app }))}
          className="px-0"
        />
      ) : null}
    </section>
  );
}

/* -------------------------------- teamPulse ------------------------------ */

export function GenUITeamPulse({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const agents = propObjectArray(props, 'agents');
  if (!agents.length) return null;
  const focus = propString(props, 'focus');

  return (
    <section className="genui-section genui-reveal flex min-w-0 flex-col gap-2" aria-label={focus || uiText(t('agentSurfaces.labels.team'))}>
      {focus ? <h4 className="text-[12px] font-semibold uppercase tracking-wide text-foreground-muted">{focus}</h4> : null}
      <ul className="genui-stagger grid min-w-0 grid-cols-1 gap-1.5 sm:grid-cols-2">
        {agents.map((agent, index) => {
          const status = propString(agent, 'status', 'idle');
          const tone = badgeTone(status);
          return (
            <li
              key={index}
              data-tone={tone}
              className="genui-tile genui-reveal flex min-w-0 items-center gap-2 px-2.5 py-2"
            >
              <span
                aria-hidden
                className={isLiveStatus(status) ? 'genui-live-dot' : 'genui-tone-dot'}
              />
              <span className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-foreground">
                {propString(agent, 'name')}
              </span>
              {propString(agent, 'role') ? (
                <span className="min-w-0 truncate text-[10.5px] text-foreground-muted">{propString(agent, 'role')}</span>
              ) : null}
              {propNumber(agent, 'queue') !== undefined ? (
                <span className="text-[10.5px] tabular-nums text-foreground-subtle">
                  {uiText(t('agentSurfaces.labels.queue'))} {propNumber(agent, 'queue')}
                </span>
              ) : null}
              <StatusBadge group="teamStatus" status={status} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
