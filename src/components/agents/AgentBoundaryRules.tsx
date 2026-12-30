import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Info,
  Loader2,
  Plus,
  Shield,
  ShieldBan,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';

import { AgentEmptyState, AgentIconTile, AgentSection, AgentSkeleton, AgentSurface } from './AgentSurfaces';
import {
  Badge,
  Button,
  IconButton,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import { api } from '@/lib/api';
import type { ApprovalRule } from '@/lib/types';
import { cn } from '@/lib/utils';

type Matcher = 'exact' | 'prefix' | 'glob';
type Decision = 'approved' | 'denied';

const MATCHERS: Matcher[] = ['exact', 'prefix', 'glob'];
const DECISIONS: Decision[] = ['denied', 'approved'];

/**
 * Per-agent action boundaries. These are ordinary approval rules with
 * `scope = agent`, so the same policy engine enforces them in the harness and
 * in the MCP path; no renderer state is trusted at execution time.
 */
export function AgentBoundaryRules({ agentId }: { agentId: string | null }) {
  const { t } = useTranslation('agents');
  const [rules, setRules] = useState<ApprovalRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState('*');
  const [matcher, setMatcher] = useState<Matcher>('prefix');
  const [pattern, setPattern] = useState('');
  const [decision, setDecision] = useState<Decision>('denied');

  const load = useCallback(async () => {
    if (!agentId) {
      setRules([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setRules(await api.listAgentBoundaryRules(agentId));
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
    if (!agentId || busy) return;
    const cleanTool = tool.trim();
    const cleanPattern = pattern.trim();
    if (!cleanTool || !cleanPattern) {
      setError(t('boundaries.validation'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.createAgentBoundaryRule(agentId, {
        tool: cleanTool,
        matcher,
        pattern: cleanPattern,
        decision,
      });
      setPattern('');
      toast.success(t('boundaries.added'));
      await load();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ruleId: string) => {
    if (!agentId || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteAgentBoundaryRule(agentId, ruleId);
      toast.success(t('boundaries.removed'));
      await load();
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  if (!agentId) {
    return (
      <AgentSurface>
        <div className="flex items-center gap-3 px-4 py-4 sm:px-5">
          <AgentIconTile icon={Shield} tone="neutral" />
          <p className="text-[12px] leading-relaxed text-foreground-muted">
            {t('boundaries.saveFirst')}
          </p>
        </div>
      </AgentSurface>
    );
  }

  return (
    <AgentSection title={t('boundaries.title')} description={t('boundaries.description')} icon={Shield}>
      <div className="space-y-4">
        <p className="agent-frame flex items-start gap-2.5 rounded-xl bg-surface/60 px-3 py-2.5 text-[11px] leading-relaxed text-foreground-subtle">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-accent" />
          <span>{t('boundaries.hint')}</span>
        </p>

        <div className="agent-frame rounded-2xl bg-surface/50 p-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="boundary-tool">{t('boundaries.tool')}</Label>
              <Input
                id="boundary-tool"
                value={tool}
                onChange={(event) => setTool(event.target.value)}
                placeholder={t('boundaries.toolPlaceholder')}
                maxLength={120}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="boundary-matcher">{t('boundaries.matcher')}</Label>
              <Select value={matcher} onValueChange={(value) => setMatcher(value as Matcher)}>
                <SelectTrigger id="boundary-matcher">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MATCHERS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`boundaries.matchers.${value}` as never)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="boundary-pattern">{t('boundaries.pattern')}</Label>
              <Input
                id="boundary-pattern"
                value={pattern}
                onChange={(event) => setPattern(event.target.value)}
                placeholder={t('boundaries.patternPlaceholder')}
                maxLength={4000}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="boundary-decision">{t('boundaries.decision')}</Label>
              <Select value={decision} onValueChange={(value) => setDecision(value as Decision)}>
                <SelectTrigger id="boundary-decision">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DECISIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`boundaries.decisions.${value}` as never)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            className="mt-3"
            size="sm"
            onClick={() => void add()}
            disabled={busy || !tool.trim() || !pattern.trim()}
          >
            {busy ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
            )}
            {t('boundaries.add')}
          </Button>
        </div>

        {error ? (
          <p
            role="alert"
            className="agent-frame-strong flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12px] text-danger"
          >
            <AlertCircle aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        ) : null}

        <section aria-label={t('boundaries.listAria')} className="space-y-2 border-t border-border/60 pt-4">
          <h3 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
            {t('boundaries.list')}
            {rules.length > 0 ? (
              <span className="agent-frame rounded-full bg-surface/70 px-2 py-0.5 text-[10px] font-medium normal-case tabular-nums text-foreground-muted">
                {rules.length}
              </span>
            ) : null}
          </h3>
          {loading ? (
            <div className="space-y-2">
              <p className="text-[12px] text-foreground-muted">{t('boundaries.loading')}</p>
              <AgentSkeleton rows={2} />
            </div>
          ) : rules.length === 0 ? (
            <AgentEmptyState icon={ShieldBan}>{t('boundaries.empty')}</AgentEmptyState>
          ) : (
            <ul className="space-y-1.5">
              {[...rules].reverse().map((rule) => {
                const approved = rule.decision === 'approved';
                return (
                  <li
                    key={rule.id}
                    className="agent-frame agent-reveal relative flex items-center gap-2.5 overflow-hidden rounded-xl bg-surface/60 px-3 py-2.5"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute inset-y-2 left-0 w-0.5 rounded-full',
                        approved ? 'bg-success' : 'bg-danger',
                      )}
                    />
                    <AgentIconTile
                      icon={approved ? ShieldCheck : ShieldBan}
                      tone={approved ? 'success' : 'danger'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-medium text-foreground">
                        {rule.tool} · {rule.matcher}
                      </p>
                      <p className="truncate text-[10px] text-foreground-muted">{rule.pattern}</p>
                    </div>
                    <Badge tone={approved ? 'success' : 'danger'}>
                      {t(`boundaries.decisions.${rule.decision}` as never)}
                    </Badge>
                    <IconButton
                      label={t('boundaries.remove')}
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void remove(rule.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </AgentSection>
  );
}
