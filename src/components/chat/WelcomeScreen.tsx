import { useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowUpRight,
  CodeXml,
  FilePlus,
  FileText,
  Globe,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { AgentIconTile } from '@/components/agents/AgentSurfaces';
import { useReduceMotion } from '@/components/layout/hooks';
import { PluginSlot } from '@/components/plugins/PluginHosts';
import { Slot } from '@/components/plugins/ui/Slot';
import { useStyleRecipe } from '@/lib/plugins/ui/recipe';
import { Kbd } from '@/components/ui';
import { cn, modKey } from '@/lib/utils';
import { BrandMark } from './BrandMark';

interface Suggestion {
  icon: LucideIcon;
  /** Stable id used as the translation base key and the React key. */
  id: 'document' | 'web' | 'file' | 'code';
}

const SUGGESTIONS: Suggestion[] = [
  { icon: FileText, id: 'document' },
  { icon: Globe, id: 'web' },
  { icon: FilePlus, id: 'file' },
  { icon: CodeXml, id: 'code' },
];

/** Literal keys per suggestion (never built from the id at runtime). */
const SUGGESTION_KEYS: Record<
  Suggestion['id'],
  { title: string; description: string; prompt: string }
> = {
  document: {
    title: 'welcome.suggestions.document.title',
    description: 'welcome.suggestions.document.description',
    prompt: 'welcome.suggestions.document.prompt',
  },
  web: {
    title: 'welcome.suggestions.web.title',
    description: 'welcome.suggestions.web.description',
    prompt: 'welcome.suggestions.web.prompt',
  },
  file: {
    title: 'welcome.suggestions.file.title',
    description: 'welcome.suggestions.file.description',
    prompt: 'welcome.suggestions.file.prompt',
  },
  code: {
    title: 'welcome.suggestions.code.title',
    description: 'welcome.suggestions.code.description',
    prompt: 'welcome.suggestions.code.prompt',
  },
};

/** Suggestions fill the composer through a `zylara:suggest` window event. */
function fillComposer(text: string) {
  window.dispatchEvent(new CustomEvent<string>('zylara:suggest', { detail: text }));
}

/** One keyboard shortcut hint in the footer pill row. */
function ShortcutHint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="agent-frame flex items-center gap-1.5 rounded-full bg-surface-raised/60 px-2.5 py-1 text-[11px] text-foreground-subtle backdrop-blur-sm">
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
      <span>{label}</span>
    </span>
  );
}

/**
 * Empty-conversation hero (DESIGN §6.1): subtle dot-grid backdrop (no glow),
 * unframed identity hero, framed suggestion cards with tonal icon tiles, and
 * quiet shortcut pills.
 */
export function WelcomeScreen() {
  const { t } = useTranslation('chat');
  const reduceMotion = useReduceMotion();
  const suggestionsId = useId();
  const welcome = useStyleRecipe(
    'chat.welcome',
    'relative isolate flex min-h-full w-full flex-col items-center justify-center self-stretch overflow-hidden',
  );

  useEffect(() => {
    /* Keep the composer focused when the welcome screen mounts (after the
       composer registered its `zylara:focus-composer` listener). */
    const frame = requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent('zylara:focus-composer'));
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={welcome.className} data-variant={welcome.variantId ?? undefined}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="agent-grid absolute inset-0" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-col items-center px-5 pb-10 pt-6 text-center sm:px-6 sm:pt-10">
        <div className="agent-reveal flex flex-col items-center">
          <BrandMark size={64} className="relative" />

          <h1 className="mt-5 text-[32px] font-semibold leading-tight tracking-tight text-foreground">
            {t('welcome.title')}
          </h1>
          <p className="mt-2.5 max-w-md text-[15px] leading-relaxed text-foreground-muted">
            {t('welcome.description')}
          </p>
        </div>

        <Slot name="chat.welcome.suggestions" owner={{}} className="mt-4 justify-center" />

        <section aria-labelledby={suggestionsId} className="mt-7 w-full">
          <div
            className="agent-reveal mb-3 flex items-center justify-center gap-2"
            style={reduceMotion ? undefined : { animationDelay: '70ms' }}
          >
            <AgentIconTile icon={Sparkles} size="sm" />
            <h2
              id={suggestionsId}
              className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle"
            >
              {t('welcome.suggestionsLabel')}
            </h2>
          </div>

          <div className="grid w-full grid-cols-1 gap-3 text-left sm:grid-cols-2">
            {SUGGESTIONS.map((suggestion, index) => {
              const Icon = suggestion.icon;
              const keys = SUGGESTION_KEYS[suggestion.id];
              const title = t(keys.title);
              const description = t(keys.description);
              const prompt = t(keys.prompt);
              return (
                <button
                  key={suggestion.id}
                  type="button"
                  onClick={() => fillComposer(prompt)}
                  style={reduceMotion ? undefined : { animationDelay: `${110 + index * 45}ms` }}
                  className={cn(
                    'ui-card agent-reveal group relative flex items-start gap-3 overflow-hidden rounded-2xl bg-surface px-4 py-3.5 text-left',
                    'transition-colors duration-150 hover:bg-surface-hover',
                    !reduceMotion && 'agent-lift',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  )}
                >
                  <AgentIconTile
                    icon={Icon}
                    tone="accent"
                    className={cn(
                      'transition-transform duration-150 ease-out-soft',
                      !reduceMotion && 'group-hover:scale-105',
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="block text-[13.5px] font-medium text-foreground">
                        {title}
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className={cn(
                          'mt-0.5 size-3.5 shrink-0 text-foreground-subtle transition-colors duration-150 group-hover:text-accent',
                          !reduceMotion &&
                            'transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5',
                        )}
                      />
                    </span>
                    <span className="mt-1 block text-[12.5px] leading-relaxed text-foreground-muted">
                      {description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <PluginSlot slot="chat.welcome.actions" className="mt-4 justify-center" compact />

        <div
          className="agent-reveal mt-7 flex flex-wrap items-center justify-center gap-2"
          style={reduceMotion ? undefined : { animationDelay: '320ms' }}
        >
          <ShortcutHint keys={[modKey, 'K']} label={t('welcome.commands')} />
          <ShortcutHint keys={[modKey, 'B']} label={t('welcome.sidebar')} />
          <ShortcutHint keys={['Enter']} label={t('welcome.send')} />
        </div>
      </div>
    </div>
  );
}
