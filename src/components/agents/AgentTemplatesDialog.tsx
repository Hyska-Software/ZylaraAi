import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';

import { AgentDialogBody } from './AgentDialogBody';
import { AgentTemplateGallery } from './AgentTemplateGallery';
import type { AgentTemplate } from '@/lib/agentTemplates';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Button,
} from '@/components/ui';

/**
 * Local template gallery. Picking one creates a normal agent with the current
 * provider/model; the editor remains the source of truth for changes.
 */
export function AgentTemplatesDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (template: AgentTemplate) => void | Promise<void>;
}) {
  const { t } = useTranslation('agents');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="pb-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-accent" />
            {t('templatesDialog.title')}
          </DialogTitle>
          <DialogDescription>
            {t('templatesDialog.description')}
          </DialogDescription>
        </DialogHeader>
        <AgentDialogBody>
          <AgentTemplateGallery onPick={onPick} />
        </AgentDialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
