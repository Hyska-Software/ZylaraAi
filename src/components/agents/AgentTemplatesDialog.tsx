import { useTranslation } from 'react-i18next';
import { Sparkles } from 'lucide-react';

import { AgentDialogBody } from './AgentDialogBody';
import { AgentIconTile } from './AgentSurfaces';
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
        <DialogHeader className="border-b border-border/70 pb-4 pr-12">
          <div className="flex items-start gap-3">
            <AgentIconTile icon={Sparkles} tone="accent" size="md" />
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-[16px]">{t('templatesDialog.title')}</DialogTitle>
              <DialogDescription className="mt-1 text-[12px] leading-relaxed">
                {t('templatesDialog.description')}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <AgentDialogBody className="py-4">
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
