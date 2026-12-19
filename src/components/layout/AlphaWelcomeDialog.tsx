import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FlaskConical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui';
import { openExternalUrl } from '@/components/chat/external';
import { useAppStore } from '@/lib/store';

const LAUNCH_COUNT_KEY = 'zylara.alphaNotice.launchCount';
const DISMISSED_KEY = 'zylara.alphaNotice.dismissed';
const MAX_NOTICE_LAUNCHES = 2;
const PROJECT_GITHUB_URL = 'https://github.com/Hyska-Software/ZylaraAi';

/** Counts app renderer launches without allowing storage issues to block startup. */
function shouldShowAlphaNotice(): boolean {
  try {
    const storage = window.localStorage;
    if (storage.getItem(DISMISSED_KEY) === '1') return false;

    const savedCount = Number(storage.getItem(LAUNCH_COUNT_KEY));
    const launchCount = Number.isSafeInteger(savedCount) && savedCount >= 0 ? savedCount : 0;
    if (launchCount >= MAX_NOTICE_LAUNCHES) return false;

    storage.setItem(LAUNCH_COUNT_KEY, String(launchCount + 1));
    return true;
  } catch {
    // Restricted storage should not prevent the app from opening the notice.
    return true;
  }
}

export function AlphaWelcomeDialog() {
  const { t } = useTranslation('common');
  const ready = useAppStore((state) => state.ready);
  const trayPromptPending = useAppStore(
    (state) => state.settings.closeToTrayPrompted === false,
  );
  const [open, setOpen] = useState(false);
  const countedThisLaunch = useRef(false);

  useEffect(() => {
    if (!ready || countedThisLaunch.current) return;
    countedThisLaunch.current = true;
    setOpen(shouldShowAlphaNotice());
  }, [ready]);

  const dismissPermanently = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      // The current popup still closes if persistence is unavailable.
    }
    setOpen(false);
  };

  return (
    <Dialog
      open={ready && open && !trayPromptPending}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setOpen(false);
      }}
    >
      <DialogContent size="md" className="p-0">
        <DialogHeader className="gap-3 px-6 pb-4 pt-6">
          <div className="flex items-start gap-3 pr-8">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <FlaskConical className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
              <Badge tone="warning" size="sm">
                {t('shell.alphaNotice.badge')}
              </Badge>
              <DialogTitle>{t('shell.alphaNotice.title')}</DialogTitle>
              <DialogDescription>{t('shell.alphaNotice.description')}</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <DialogFooter className="justify-between gap-3 px-6 py-4">
          <Button variant="ghost" size="sm" onClick={dismissPermanently}>
            {t('shell.alphaNotice.dontShowAgain')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            rightIcon={<ExternalLink className="size-3.5" strokeWidth={1.75} />}
            onClick={() => void openExternalUrl(PROJECT_GITHUB_URL)}
          >
            {t('shell.alphaNotice.openGithub')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
