import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { asStringArray, propBool, propObjectArray, propString, runGenUIAction, type GenUIValue } from '@/lib/genui';
import { cn } from '@/lib/utils';
import { Button, ProgressBar } from '@/components/ui';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, GenUIVisual } from './GenUIMedia';

const NAV_BUTTON =
  'inline-flex min-h-8 items-center justify-center gap-1 rounded-lg border border-border px-2.5 text-[11.5px] font-medium text-foreground-muted hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40';

/* --------------------------------- quiz --------------------------------- */

function questionAnswer(question: Record<string, GenUIValue>): string {
  return propString(question, 'answer');
}

export function GenUIQuiz({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const groupId = `${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-quiz`;
  const questions = propObjectArray(props, 'questions');
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});

  if (!questions.length) return null;
  const current = Math.min(index, questions.length - 1);
  const question = questions[current];
  const prompt = propString(question, 'prompt');
  const options = asStringArray(question.options);
  const answer = questionAnswer(question);
  const choice = selected[current] ?? '';
  const isRevealed = revealed[current] ?? false;
  const validAnswer = options.includes(answer);
  const correct = validAnswer && choice === answer;
  const score = questions.filter((entry, position) => {
    const expected = questionAnswer(entry);
    return asStringArray(entry.options).includes(expected) && selected[position] === expected;
  }).length;
  const isLast = current === questions.length - 1;

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-surface-raised p-3" aria-labelledby={`${groupId}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={`${groupId}-title`} className="text-[13px] font-semibold text-foreground">
          {propString(props, 'title') || t('quiz.title')}
        </h4>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {t('quiz.progress', { current: current + 1, total: questions.length })}
        </span>
      </div>
      <ProgressBar value={Math.round(((current + 1) / questions.length) * 100)} size="sm" tone="accent" label={t('quiz.title')} />
      <GenUIVisual props={question} title={prompt} aspect="wide" className="w-full" />
      <p className="text-[12.5px] font-medium leading-relaxed text-foreground">{prompt}</p>
      <div role="radiogroup" aria-label={prompt} className="flex flex-col gap-1">
        {options.map((option, optionIndex) => {
          const chosen = choice === option;
          return (
            <button
              key={`${option}-${optionIndex}`}
              type="button"
              role="radio"
              aria-checked={chosen}
              disabled={isRevealed}
              onClick={() => setSelected((previous) => ({ ...previous, [current]: option }))}
              className={cn(
                'flex min-h-9 items-start gap-2.5 rounded-lg border border-border px-2.5 py-2 text-left transition-colors duration-150',
                'hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:transition-none',
                chosen && 'border-accent bg-surface',
                isRevealed && chosen ? (correct ? 'text-success' : 'text-danger') : 'text-foreground',
              )}
            >
              <span aria-hidden className="mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border border-border-strong">
                {chosen ? <Check className="size-3" /> : null}
              </span>
              <span className="min-w-0 flex-1 text-[12px]">{option}</span>
            </button>
          );
        })}
      </div>
      <div aria-live="polite" className="flex min-h-4 flex-col gap-1 text-[11.5px]">
        {isRevealed ? (
          <>
            <span className={cn('font-medium', correct ? 'text-success' : 'text-danger')}>
              {validAnswer ? (correct ? t('quiz.correct') : t('quiz.incorrect', { answer })) : t('quiz.invalidAnswer')}
            </span>
            {propString(question, 'explanation') ? (
              <span className="leading-relaxed text-foreground-muted">{propString(question, 'explanation')}</span>
            ) : null}
            {!correct && propString(question, 'hint') ? (
              <span className="text-foreground-subtle">{propString(question, 'hint')}</span>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={!choice || isRevealed}
          onClick={() => setRevealed((previous) => ({ ...previous, [current]: true }))}
        >
          {t('quiz.check')}
        </Button>
        <button
          type="button"
          disabled={current === 0}
          onClick={() => setIndex((previous) => Math.max(0, previous - 1))}
          className={cn(NAV_BUTTON, 'disabled:opacity-40')}
          aria-label={t('quiz.previous')}
        >
          <ChevronLeft aria-hidden className="size-3.5" /> {t('quiz.previous')}
        </button>
        {!isLast ? (
          <button
            type="button"
            onClick={() => setIndex((previous) => Math.min(questions.length - 1, previous + 1))}
            className={NAV_BUTTON}
            aria-label={t('quiz.next')}
          >
            {t('quiz.next')} <ChevronRight aria-hidden className="size-3.5" />
          </button>
        ) : null}
        {isLast && propString(props, 'submitLabel') ? (
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              const prefix = propString(props, 'submitPrefix').trimEnd() || t('quiz.defaultPrefix');
              void runGenUIAction({
                label: propString(props, 'submitLabel'),
                prompt: `${prefix} ${t('quiz.score', { score, total: questions.length })}`,
              });
            }}
          >
            {propString(props, 'submitLabel')}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/* ------------------------------- flashcards ------------------------------ */

export function GenUIFlashcards({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const cards = propObjectArray(props, 'cards');
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  if (!cards.length) return null;
  const current = Math.min(index, cards.length - 1);
  const card = cards[current];
  const front = propString(card, 'front');
  const back = propString(card, 'back');
  const move = (delta: number) => {
    setIndex((previous) => Math.min(cards.length - 1, Math.max(0, previous + delta)));
    setFlipped(false);
  };

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised p-3" aria-label={propString(props, 'title') || t('flashcards.aria')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-foreground-muted">{propString(props, 'title') || t('flashcards.aria')}</span>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {t('flashcards.progress', { current: current + 1, total: cards.length })}
        </span>
      </div>
      <button
        type="button"
        aria-pressed={flipped}
        aria-label={flipped ? t('flashcards.showFront') : t('flashcards.showBack')}
        onClick={() => setFlipped((previous) => !previous)}
        className="flex min-h-32 min-w-0 flex-col items-start gap-2 rounded-xl border border-border bg-surface p-3 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        {!flipped ? <GenUIVisual props={card} title={front} aspect="wide" className="w-full" /> : null}
        <span className="text-[10px] uppercase tracking-wide text-foreground-subtle">
          {flipped ? t('flashcards.back') : t('flashcards.front')}
        </span>
        <span className="text-[13px] leading-relaxed text-foreground">{flipped ? back : front}</span>
      </button>
      <div aria-live="polite" className="sr-only">{flipped ? back : front}</div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => move(-1)} disabled={current === 0} className={cn(NAV_BUTTON, 'disabled:opacity-40')} aria-label={t('flashcards.previous')}>
          <ChevronLeft aria-hidden className="size-3.5" /> {t('flashcards.previous')}
        </button>
        <button type="button" onClick={() => setFlipped((previous) => !previous)} className={NAV_BUTTON} aria-label={flipped ? t('flashcards.showFront') : t('flashcards.showBack')}>
          <RotateCcw aria-hidden className="size-3.5" /> {t('flashcards.flip')}
        </button>
        <button type="button" onClick={() => move(1)} disabled={current === cards.length - 1} className={cn(NAV_BUTTON, 'disabled:opacity-40')} aria-label={t('flashcards.next')}>
          {t('flashcards.next')} <ChevronRight aria-hidden className="size-3.5" />
        </button>
      </div>
    </section>
  );
}

/* -------------------------------- carousel ------------------------------- */

export function GenUICarousel({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const items = propObjectArray(props, 'items');
  const [index, setIndex] = useState(0);
  const loop = propBool(props, 'loop', true);

  if (!items.length) return null;
  const current = Math.min(index, items.length - 1);
  const item = items[current];
  const title = propString(item, 'title');
  const move = (delta: number) => {
    setIndex((previous) => {
      const next = previous + delta;
      if (next < 0) return loop ? items.length - 1 : 0;
      if (next >= items.length) return loop ? 0 : items.length - 1;
      return next;
    });
  };

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label={propString(props, 'title') || t('carousel.aria')}
      className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">{propString(props, 'title') || t('carousel.aria')}</span>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {t('carousel.progress', { current: current + 1, total: items.length })}
        </span>
      </div>
      <div aria-live="polite" className="flex min-w-0 flex-col gap-2">
        <GenUIVisual props={item} title={title} aspect="wide" className="w-full" />
        <div className="flex min-w-0 flex-col gap-1">
          <h4 className="text-[13px] font-semibold text-foreground">{title}</h4>
          {propString(item, 'description') ? (
            <p className="text-[11.5px] leading-relaxed text-foreground-muted">{propString(item, 'description')}</p>
          ) : null}
          {propString(item, 'href') ? (
            <ExternalButton href={propString(item, 'href')} label={t('carousel.open')} ariaLabel={t('media.openAria', { label: title })} className="px-0" />
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1" role="group" aria-label={t('carousel.dots')}>
          {items.map((_, dot) => (
            <button
              key={dot}
              type="button"
              aria-label={t('carousel.goTo', { index: dot + 1 })}
              aria-current={dot === current ? 'true' : undefined}
              onClick={() => setIndex(dot)}
              className={cn('size-4 rounded-full border border-border', dot === current ? 'bg-accent' : 'bg-surface')}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => move(-1)} className={NAV_BUTTON} aria-label={t('carousel.previous')}>
            <ChevronLeft aria-hidden className="size-3.5" /> {t('carousel.previous')}
          </button>
          <button type="button" onClick={() => move(1)} className={NAV_BUTTON} aria-label={t('carousel.next')}>
            {t('carousel.next')} <ChevronRight aria-hidden className="size-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------ walkthrough ------------------------------ */

export interface GenUIWalkthroughProps {
  props?: Record<string, GenUIValue>;
  panels: ReactNode[];
  labels: string[];
}

/** Locally navigated teaching steps; the renderer supplies already-rendered panels. */
export function GenUIWalkthrough({ props, panels, labels }: GenUIWalkthroughProps) {
  const { t } = useTranslation('genui');
  const [step, setStep] = useState(0);
  if (!panels.length) return null;
  const current = Math.min(step, panels.length - 1);
  const stepLabel = propString(props, 'stepLabel');

  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-surface-raised p-3" aria-label={propString(props, 'title') || t('walkthrough.aria')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[13px] font-semibold text-foreground">{propString(props, 'title') || t('walkthrough.aria')}</h4>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {stepLabel ? `${stepLabel} ${current + 1}/${panels.length}` : t('walkthrough.progress', { current: current + 1, total: panels.length })}
        </span>
      </div>
      <ProgressBar value={Math.round(((current + 1) / panels.length) * 100)} size="sm" tone="accent" label={t('walkthrough.aria')} />
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('walkthrough.steps')}>
        {labels.map((label, index) => (
          <button
            key={index}
            type="button"
            aria-current={index === current ? 'step' : undefined}
            onClick={() => setStep(index)}
            className={cn(
              'min-h-8 rounded-lg px-2.5 text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              index === current ? 'bg-surface text-foreground' : 'text-foreground-muted hover:bg-surface-hover',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="min-w-0">{panels[current]}</div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => setStep((previous) => Math.max(0, previous - 1))} disabled={current === 0} className={cn(NAV_BUTTON, 'disabled:opacity-40')} aria-label={t('walkthrough.previous')}>
          <ChevronLeft aria-hidden className="size-3.5" /> {t('walkthrough.previous')}
        </button>
        <button type="button" onClick={() => setStep((previous) => Math.min(panels.length - 1, previous + 1))} disabled={current === panels.length - 1} className={cn(NAV_BUTTON, 'disabled:opacity-40')} aria-label={t('walkthrough.next')}>
          {t('walkthrough.next')} <ChevronRight aria-hidden className="size-3.5" />
        </button>
      </div>
    </section>
  );
}
