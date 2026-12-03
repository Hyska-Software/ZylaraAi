import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Plus, ShieldBan, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Badge, Button, IconButton, Input, Label, NativeSelect } from '@/components/ui';
import { api } from '@/lib/api';
import type { ApprovalRule } from '@/lib/types';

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
    return <p className="text-[12px] text-foreground-muted">{t('boundaries.saveFirst')}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-surface p-4">
        <p className="text-[12px] leading-relaxed text-foreground-muted">
          {t('boundaries.description')}
        </p>
        <p className="mt-2 text-[11px] leading-relaxed text-foreground-subtle">
          {t('boundaries.hint')}
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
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
            <NativeSelect
              id="boundary-matcher"
              value={matcher}
              onChange={(event) => setMatcher(event.target.value as Matcher)}
            >
              {MATCHERS.map((value) => (
                <option key={value} value={value}>
                  {t(`boundaries.matchers.${value}` as never)}
                </option>
              ))}
            </NativeSelect>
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
            <NativeSelect
              id="boundary-decision"
              value={decision}
              onChange={(event) => setDecision(event.target.value as Decision)}
            >
              {DECISIONS.map((value) => (
                <option key={value} value={value}>
                  {t(`boundaries.decisions.${value}` as never)}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        <Button
          className="mt-3"
          size="sm"
          onClick={() => void add()}
          disabled={busy || !tool.trim() || !pattern.trim()}
        >
          {busy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Plus className="mr-1.5 size-3.5" />}
          {t('boundaries.add')}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">
          {error}
        </p>
      ) : null}

      <section aria-label={t('boundaries.listAria')} className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-subtle">
          {t('boundaries.list')}
        </h3>
        {loading ? (
          <p className="text-[12px] text-foreground-muted">{t('boundaries.loading')}</p>
        ) : rules.length === 0 ? (
          <p className="text-[12px] text-foreground-muted">{t('boundaries.empty')}</p>
        ) : (
          <ul className="space-y-1.5">
            {[...rules].reverse().map((rule) => (
              <li
                key={rule.id}
                className="flex items-center gap-2 rounded-xl bg-surface-hover px-3 py-2"
              >
                {rule.decision === 'approved' ? (
                  <ShieldCheck aria-hidden className="size-4 shrink-0 text-success" />
                ) : (
                  <ShieldBan aria-hidden className="size-4 shrink-0 text-danger" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12px] text-foreground">
                    {rule.tool} · {rule.matcher}
                  </p>
                  <p className="truncate text-[10px] text-foreground-muted">{rule.pattern}</p>
                </div>
                <Badge tone={rule.decision === 'approved' ? 'success' : 'danger'}>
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
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
