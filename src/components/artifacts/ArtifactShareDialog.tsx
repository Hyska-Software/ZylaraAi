import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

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
} from '@/components/ui';
import { api } from '@/lib/api';
import { useAgentStore } from '@/lib/store';
import type { Artifact, Conversation } from '@/lib/types';

/**
 * Explicit, human-confirmed copy of an artifact into another agent's private
 * workspace. The backend re-resolves both ids and confines the destination.
 */
export function ArtifactShareDialog({
  artifact,
  open,
  onOpenChange,
}: {
  artifact: Artifact;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation('artifacts');
  const agents = useAgentStore((state) => state.agentsById);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [targetId, setTargetId] = useState('');
  const [relativePath, setRelativePath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void api
      .listConversations()
      .then((list) => {
        if (cancelled) return;
        const targets = list.filter(
          (conversation) => conversation.mode === 'agent' && conversation.agentId,
        );
        setConversations(targets);
        setTargetId((current) => current || targets[0]?.id || '');
      })
      .catch((caught) => {
        if (!cancelled) setError(String(caught));
      });
    setRelativePath(artifact.name);
    setError(null);
    return () => {
      cancelled = true;
    };
  }, [open, artifact.name]);

  const confirm = useCallback(async () => {
    if (!targetId || !relativePath.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.shareAgentArtifact(artifact.id, targetId, relativePath.trim());
      toast.success(t('card.shareSuccess'));
      onOpenChange(false);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  }, [artifact.id, busy, onOpenChange, relativePath, t, targetId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('share.title')}</DialogTitle>
          <DialogDescription>{t('share.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="artifact-share-target">{t('share.target')}</Label>
            <Select value={targetId} onValueChange={(value) => setTargetId(value)}>
              <SelectTrigger id="artifact-share-target">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {conversations.length === 0 ? (
                  <SelectItem value="">{t('share.empty')}</SelectItem>
                ) : (
                  conversations.map((conversation) => (
                    <SelectItem key={conversation.id} value={conversation.id}>
                      {agents[conversation.agentId ?? '']?.name ?? t('share.unknownAgent')} ·{' '}
                      {conversation.title}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="artifact-share-path">{t('share.path')}</Label>
            <Input
              id="artifact-share-path"
              value={relativePath}
              onChange={(event) => setRelativePath(event.target.value)}
              placeholder={t('share.pathPlaceholder')}
              maxLength={4000}
            />
            <p className="text-[11px] text-foreground-muted">{t('share.pathHint')}</p>
          </div>
          {error ? (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            {t('share.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => void confirm()}
            disabled={busy || !targetId || !relativePath.trim()}
          >
            {t('share.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
