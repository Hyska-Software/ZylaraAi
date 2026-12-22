import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Button, Textarea } from '@/components/ui';
import { api } from '@/lib/api';

export function AgentTaskResponseForm({ taskId }: { taskId: string }) {
  const { t } = useTranslation('agents');
  const [response, setResponse] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!response.trim() || busy) return;
    setBusy(true);
    try {
      await api.respondAgentTask(taskId, response.trim());
      setResponse('');
    } catch (error) {
      toast.error(t('tasks.responseError'), { description: String(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2.5 space-y-2 rounded-xl bg-surface/60 p-2.5 ring-1 ring-inset ring-border/60">
      <Textarea
        aria-label={t('tasks.response')}
        value={response}
        maxLength={8000}
        onChange={(event) => setResponse(event.target.value)}
        rows={2}
        className="min-h-16 resize-y text-[12px]"
      />
      <Button
        variant="primary"
        size="sm"
        className="w-full"
        loading={busy}
        disabled={busy || !response.trim()}
        onClick={() => void submit()}
      >
        {t('tasks.sendResponse')}
      </Button>
    </div>
  );
}
