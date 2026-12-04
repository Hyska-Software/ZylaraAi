import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalLink, KeyRound, PlugZap, Send, Wrench } from 'lucide-react';
import { openExternal } from '@/lib/genui/open-external';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ScrollArea,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';

const API_KEYS_URL = 'https://dashboard.composio.dev/~/project/settings/api-keys';
const QUICKSTART_URL = 'https://docs.composio.dev/docs/quickstart';
const CONNECT_DOCS_URL = 'https://docs.composio.dev/docs/composio-connect';

function GuideSection({
  title,
  steps,
  children,
}: {
  title: string;
  steps: string[];
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => (
          <li key={step} className="flex gap-3 text-xs leading-relaxed text-foreground-muted">
            <span
              aria-hidden="true"
              className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[10px] font-semibold text-accent"
            >
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {children ? <div className="flex flex-wrap gap-2">{children}</div> : null}
    </section>
  );
}

function ExternalLinkButton({ label, url }: { label: string; url: string }) {
  return (
    <Button type="button" size="sm" variant="secondary" onClick={() => void openExternal(url)}>
      <ExternalLink aria-hidden="true" className="size-4" />
      {label}
    </Button>
  );
}

export function AppsGuideDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { t } = useTranslation('settings');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="xl" className="p-0">
        <DialogHeader className="border-b border-border pr-10">
          <DialogTitle>{t('apps.guide.title')}</DialogTitle>
          <DialogDescription>{t('apps.guide.description')}</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="setup" className="flex min-h-0 flex-1 flex-col">
          <TabsList className="mx-6 mt-4 self-start">
            <TabsTrigger value="setup">
              <KeyRound aria-hidden="true" />
              {t('apps.guide.tabs.setup')}
            </TabsTrigger>
            <TabsTrigger value="connect">
              <PlugZap aria-hidden="true" />
              {t('apps.guide.tabs.connect')}
            </TabsTrigger>
            <TabsTrigger value="use">
              <Send aria-hidden="true" />
              {t('apps.guide.tabs.use')}
            </TabsTrigger>
            <TabsTrigger value="manage">
              <Wrench aria-hidden="true" />
              {t('apps.guide.tabs.manage')}
            </TabsTrigger>
          </TabsList>
          <ScrollArea className="min-h-0 flex-1">
            <div className="px-6 py-5">
              <TabsContent value="setup">
                <GuideSection
                  title={t('apps.guide.setup.title')}
                  steps={[
                    t('apps.guide.setup.step1'),
                    t('apps.guide.setup.step2'),
                    t('apps.guide.setup.step3'),
                    t('apps.guide.setup.step4'),
                  ]}
                >
                  <ExternalLinkButton
                    label={t('apps.guide.setup.openDashboard')}
                    url={API_KEYS_URL}
                  />
                </GuideSection>
              </TabsContent>
              <TabsContent value="connect">
                <GuideSection
                  title={t('apps.guide.connect.title')}
                  steps={[
                    t('apps.guide.connect.step1'),
                    t('apps.guide.connect.step2'),
                    t('apps.guide.connect.step3'),
                  ]}
                />
              </TabsContent>
              <TabsContent value="use">
                <GuideSection
                  title={t('apps.guide.use.title')}
                  steps={[
                    t('apps.guide.use.step1'),
                    t('apps.guide.use.step2'),
                    t('apps.guide.use.step3'),
                    t('apps.guide.use.step4'),
                    t('apps.guide.use.step5'),
                  ]}
                />
              </TabsContent>
              <TabsContent value="manage">
                <GuideSection
                  title={t('apps.guide.manage.title')}
                  steps={[
                    t('apps.guide.manage.step1'),
                    t('apps.guide.manage.step2'),
                    t('apps.guide.manage.step3'),
                    t('apps.guide.manage.step4'),
                  ]}
                >
                  <ExternalLinkButton label={t('apps.guide.manage.openDocs')} url={QUICKSTART_URL} />
                  <ExternalLinkButton
                    label={t('apps.guide.manage.openConnectDocs')}
                    url={CONNECT_DOCS_URL}
                  />
                </GuideSection>
              </TabsContent>
            </div>
          </ScrollArea>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
