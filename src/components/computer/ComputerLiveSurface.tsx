import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe2, Monitor, RefreshCw } from 'lucide-react';

import { PrivateDesktopViewer } from '@/components/agents/PrivateDesktopViewer';
import { ComputerActionOverlay } from '@/components/computer/ComputerActionOverlay';
import { useBrowserLiveFrames } from '@/components/computer/useBrowserLiveFrames';
import { useComputerLiveActivity } from '@/components/computer/useComputerLiveActivity';
import { useComputerPreview } from '@/components/computer/useComputerPreview';
import { Button, Spinner } from '@/components/ui';

function SurfacePlaceholder({
  icon,
  title,
  detail,
  action,
}: {
  icon: ReactNode;
  title: string;
  detail?: string | null;
  action?: ReactNode;
}) {
  return (
    <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 bg-background p-4 text-center">
      <span className="flex size-8 items-center justify-center rounded-xl bg-surface-raised text-foreground-muted">
        {icon}
      </span>
      <p className="max-w-64 text-[12px] font-medium leading-relaxed text-foreground">{title}</p>
      {detail ? (
        <p className="line-clamp-2 max-w-full break-words text-[10.5px] leading-relaxed text-danger">
          {detail}
        </p>
      ) : null}
      {action}
    </div>
  );
}

function DesktopLiveSurface({
  conversationId,
  agentName,
  onOpenPanel,
}: {
  conversationId: string;
  agentName: string;
  onOpenPanel: () => void;
}) {
  const { t } = useTranslation('agents');
  const { preview, error, loading, refresh } = useComputerPreview(conversationId, true);
  const activity = useComputerLiveActivity(conversationId, true);

  if (error) {
    return (
      <SurfacePlaceholder
        icon={<Monitor aria-hidden="true" className="size-4" />}
        title={t('computerLive.surfaceError')}
        detail={error}
        action={
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            leftIcon={<RefreshCw aria-hidden="true" className="size-3.5" />}
            onClick={() => void refresh()}
          >
            {t('common:actions.retry')}
          </Button>
        }
      />
    );
  }
  if (!preview) {
    return (
      <div className="flex aspect-video items-center justify-center bg-background" role="status">
        <Spinner size="md" className="text-accent" label={t('computerLive.connecting')} />
      </div>
    );
  }

  const frame = { width: preview.width, height: preview.height };
  const overlay = (
    <ComputerActionOverlay activity={activity} target="desktop" frame={frame} />
  );
  if (preview.backend === 'docker') {
    return (
      <PrivateDesktopViewer
        conversationId={conversationId}
        agentName={agentName}
        interactive={false}
        busy={false}
        onTakeControl={onOpenPanel}
        onReleaseControl={() => undefined}
        overlay={overlay}
      />
    );
  }
  return (
    <div className="relative aspect-video overflow-hidden bg-background">
      <img
        src={preview.dataUrl}
        alt={t('computerLive.desktopAlt', { name: agentName })}
        className="size-full object-contain"
      />
      {overlay}
    </div>
  );
}

function BrowserLiveSurface({
  conversationId,
  agentName,
  onOpenPanel,
}: {
  conversationId: string;
  agentName: string;
  onOpenPanel: () => void;
}) {
  const { t } = useTranslation('agents');
  const { status, frame, error } = useBrowserLiveFrames(conversationId, true);
  const activity = useComputerLiveActivity(conversationId, true);

  if (error || (status && !status.running)) {
    return (
      <SurfacePlaceholder
        icon={<Globe2 aria-hidden="true" className="size-4" />}
        title={t('computerLive.browserIdle')}
        detail={error}
        action={
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Globe2 aria-hidden="true" className="size-3.5" />}
            onClick={onOpenPanel}
          >
            {t('computerLive.openInPanel')}
          </Button>
        }
      />
    );
  }
  if (!status || !frame) {
    return (
      <div className="flex aspect-video items-center justify-center bg-background" role="status">
        <Spinner size="md" className="text-accent" label={t('computerLive.connecting')} />
      </div>
    );
  }
  return (
    <div className="relative aspect-video overflow-hidden bg-background">
      <img
        src={frame.dataUrl}
        alt={t('computerLive.browserAlt', { name: agentName })}
        className="size-full object-contain"
      />
      <ComputerActionOverlay
        activity={activity}
        target="browser"
        frame={{ width: frame.width, height: frame.height }}
      />
    </div>
  );
}

export interface ComputerLiveSurfaceProps {
  conversationId: string;
  agentName: string;
  target: 'desktop' | 'browser';
  onOpenPanel: () => void;
}

/** View-only live surface for the floating computer-use viewer. */
export function ComputerLiveSurface({ conversationId, agentName, target, onOpenPanel }: ComputerLiveSurfaceProps) {
  if (target === 'browser') {
    return (
      <BrowserLiveSurface
        conversationId={conversationId}
        agentName={agentName}
        onOpenPanel={onOpenPanel}
      />
    );
  }
  return (
    <DesktopLiveSurface
      conversationId={conversationId}
      agentName={agentName}
      onOpenPanel={onOpenPanel}
    />
  );
}
