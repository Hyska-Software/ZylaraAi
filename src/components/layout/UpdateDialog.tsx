/**
 * Modal notice for a newly discovered release. It owns only the presentation
 * of the release notes and the three explicit choices; download, verification
 * and install stay in the shared update store.
 */
import { useEffect } from 'react';
import { ArrowUpCircle, CheckCircle2, ExternalLink, Loader2 } from 'lucide-react';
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
  ProgressBar,
} from '@/components/ui';
import { openExternalUrl } from '@/components/chat/external';
import { canSelfInstall, useAppStore, useUpdateStore } from '@/lib/store';
import type { UpdateInfo } from '@/lib/types';
import { formatBytes } from '@/lib/utils';
import {
  ErrorBox,
  installHint,
  installLabel,
  plainNotes,
  primaryLabel,
  releasedLabel,
} from './UpdatePanel';

function busyPhase(phase: string): boolean {
  return (
    phase === 'checking' ||
    phase === 'downloading' ||
    phase === 'verifying' ||
    phase === 'installing'
  );
}

function DownloadProgress() {
  const { t } = useTranslation('common');
  const phase = useUpdateStore((state) => state.phase);
  const progress = useUpdateStore((state) => state.progress);
  const info = useUpdateStore((state) => state.info);
  const cancel = useUpdateStore((state) => state.cancel);
  if (phase !== 'downloading' && phase !== 'verifying') return null;

  const total = progress?.total ?? info?.asset?.size ?? 0;
  const percent = progress?.percent ?? 0;
  return (
    <div className="mt-4 rounded-xl bg-surface px-3 py-3">
      <div className="flex items-center justify-between gap-3 text-[12px]">
        <span className="text-foreground-muted">
          {phase === 'verifying'
            ? t('shell.update.verifyingIntegrity')
            : t('shell.update.progress', {
                received: formatBytes(progress?.received ?? 0),
                total: formatBytes(total),
              })}
        </span>
        <span className="font-mono tabular-nums text-foreground-muted">
          {phase === 'verifying' ? '—' : `${Math.round(percent)}%`}
        </span>
      </div>
      <ProgressBar
        value={phase === 'verifying' ? null : percent}
        label={t('shell.update.downloadLabel')}
        size="sm"
        className="mt-2"
      />
      {phase === 'downloading' ? (
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-[11px] text-foreground-subtle">
            {progress
              ? t('shell.update.speed', { speed: formatBytes(progress.bytesPerSec) })
              : t('shell.update.keepOpen')}
          </span>
          <Button size="sm" variant="ghost" onClick={() => void cancel()}>
            {t('actions.cancel')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ModalPrimaryAction({ info }: { info: UpdateInfo }) {
  const { t } = useTranslation('common');
  const phase = useUpdateStore((state) => state.phase);
  const downloaded = useUpdateStore((state) => state.downloaded);
  const managed = useUpdateStore((state) => state.managed);
  const progress = useUpdateStore((state) => state.progress);
  const error = useUpdateStore((state) => state.error);
  const errorScope = useUpdateStore((state) => state.errorScope);
  const download = useUpdateStore((state) => state.download);
  const install = useUpdateStore((state) => state.install);
  const kind = info.asset?.kind;

  if (phase === 'installing') {
    return (
      <Button variant="primary" loading disabled>
        {canSelfInstall(managed, kind)
          ? t('shell.update.installingManaged')
          : t('shell.update.installing')}
      </Button>
    );
  }

  if (phase === 'downloading' || phase === 'verifying') {
    return (
      <Button variant="primary" loading disabled>
        {phase === 'verifying'
          ? t('shell.update.verifyingTitle')
          : t('shell.update.downloadingTitle', {
              percent: Math.round(progress?.percent ?? 0),
            })}
      </Button>
    );
  }

  if (phase === 'ready' && downloaded) {
    return (
      <Button
        variant="primary"
        leftIcon={<CheckCircle2 className="size-4" strokeWidth={1.75} />}
        onClick={() => void install()}
      >
        {installLabel(kind, managed)}
      </Button>
    );
  }

  if (!info.asset) {
    return (
      <Button
        variant="primary"
        rightIcon={<ExternalLink className="size-3.5" strokeWidth={1.75} />}
        onClick={() => void openExternalUrl(info.htmlUrl)}
      >
        {t('shell.update.viewGithub')}
      </Button>
    );
  }

  return (
    <Button variant="primary" onClick={() => void download()}>
      {errorScope === 'download' && error ? t('actions.retry') : primaryLabel(kind)}
    </Button>
  );
}

/** Global release notice: notes plus update, remind-later and skip actions. */
export function UpdateDialog() {
  const { t } = useTranslation('common');
  const ready = useAppStore((state) => state.ready);
  const modalOpen = useUpdateStore((state) => state.modalOpen);
  const info = useUpdateStore((state) => state.info);
  const managed = useUpdateStore((state) => state.managed);
  const notes = useUpdateStore((state) =>
    info ? state.notes[info.latestVersion] : undefined,
  );
  const notesLoading = useUpdateStore((state) => state.notesLoading);
  const phase = useUpdateStore((state) => state.phase);
  const downloaded = useUpdateStore((state) => state.downloaded);
  const hideModal = useUpdateStore((state) => state.hideModal);
  const remindLater = useUpdateStore((state) => state.remindLater);
  const skip = useUpdateStore((state) => state.skip);
  const loadNotes = useUpdateStore((state) => state.loadNotes);
  const version = info?.latestVersion;
  const busy = busyPhase(phase);

  useEffect(() => {
    if (modalOpen && version) void loadNotes();
  }, [loadNotes, modalOpen, version]);

  return (
    <Dialog open={ready && modalOpen && Boolean(info)} onOpenChange={(open) => !open && hideModal()}>
      <DialogContent size="md">
        {info ? (
          <>
            <DialogHeader>
              <div className="flex items-start gap-3 pr-8">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <ArrowUpCircle className="size-5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0 flex-1">
                  <DialogTitle>
                    {t('shell.update.dialog.title', { version: info.latestVersion })}
                  </DialogTitle>
                  <DialogDescription>
                    {info.releaseName}
                    {releasedLabel(info.releasedAt)
                      ? ` · ${releasedLabel(info.releasedAt)}`
                      : ''}
                  </DialogDescription>
                </div>
                <Badge tone="accent" size="sm">
                  {t('shell.update.newBadge')}
                </Badge>
              </div>
            </DialogHeader>

            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
              <p className="text-[13px] leading-relaxed text-foreground-muted">
                {t('shell.update.dialog.description', {
                  version: info.latestVersion,
                  current: info.currentVersion,
                })}
              </p>

              <div className="mt-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-foreground-subtle">
                  {t('shell.update.whatsNew')}
                </p>
                {notesLoading === info.latestVersion ? (
                  <div className="mt-2 flex flex-col gap-1.5" aria-label={t('shell.update.loadingNotes')}>
                    <span className="h-2.5 w-11/12 animate-pulse rounded bg-surface-hover motion-reduce:animate-none" />
                    <span className="h-2.5 w-3/4 animate-pulse rounded bg-surface-hover motion-reduce:animate-none" />
                    <span className="h-2.5 w-2/3 animate-pulse rounded bg-surface-hover motion-reduce:animate-none" />
                  </div>
                ) : notes?.notes ? (
                  <div className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-foreground-muted">
                    {plainNotes(notes.notes)}
                  </div>
                ) : (
                  <p className="mt-2 text-[12.5px] leading-relaxed text-foreground-muted">
                    {t('shell.update.notesFallback')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void openExternalUrl(notes?.htmlUrl ?? info.htmlUrl)}
                  className="mt-2 inline-flex items-center gap-1 text-[11.5px] font-medium text-accent hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  {t('shell.update.viewGithub')}
                  <ExternalLink className="size-3" strokeWidth={1.75} />
                </button>
              </div>

              {info.stale ? (
                <p className="mt-3 text-[11.5px] text-warning">{t('shell.update.stale')}</p>
              ) : null}

              <DownloadProgress />
              <ErrorBox />

              {phase === 'ready' && downloaded ? (
                <p className="mt-3 text-[11.5px] leading-relaxed text-foreground-subtle">
                  {installHint(info.asset?.kind, managed, info.latestVersion)}
                </p>
              ) : null}
            </div>

            <DialogFooter>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void skip()}
              >
                {t('shell.update.skip')}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                leftIcon={
                  busy ? (
                    <Loader2
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      strokeWidth={1.75}
                    />
                  ) : undefined
                }
                onClick={() => void remindLater()}
              >
                {t('shell.update.dialog.remindLater')}
              </Button>
              <ModalPrimaryAction info={info} />
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
