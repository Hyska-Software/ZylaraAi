import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import { asStringArray, propBool, propObjectArray, propString, runGenUIAction, type GenUIValue } from '@/lib/genui';
import { cn } from '@/lib/utils';
import { Button, ProgressBar } from '@/components/ui';
import type { GenUINodeProps } from './GenUILayout';
import { ExternalButton, GenUIVisual } from './GenUIMedia';

const NAV_BUTTON =
  'genui-chip inline-flex min-h-8 items-center justify-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium text-foreground-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40';

type PanelDirection = 'next' | 'prev';

/* --------------------------------- quiz --------------------------------- */

function questionAnswer(question: Record<string, GenUIValue>): string {
  return propString(question, 'answer');
}

export function GenUIQuiz({ props }: GenUINodeProps) {
  const { t } = useTranslation('genui');
  const groupId = `${useId().replace(/[^a-zA-Z0-9_-]/g, '')}-quiz`;
  const questions = propObjectArray(props, 'questions');
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<PanelDirection>('next');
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
  const go = (delta: number) => {
    setDirection(delta > 0 ? 'next' : 'prev');
    setIndex((previous) => Math.min(questions.length - 1, Math.max(0, previous + delta)));
  };

  return (
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-3" aria-labelledby={`${groupId}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id={`${groupId}-title`} className="text-[13px] font-semibold text-foreground">
          {propString(props, 'title') || t('quiz.title')}
        </h4>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {t('quiz.progress', { current: current + 1, total: questions.length })}
        </span>
      </div>
      <ProgressBar value={Math.round(((current + 1) / questions.length) * 100)} size="sm" tone="accent" label={t('quiz.title')} />
      <div key={current} data-genui-dir={direction} className="genui-panel-enter flex min-w-0 flex-col gap-2.5">
        <GenUIVisual props={question} title={prompt} aspect="wide" className="w-full" />
        <p className="text-[12.5px] font-medium leading-relaxed text-foreground">{prompt}</p>
        <div role="radiogroup" aria-label={prompt} className="flex flex-col gap-1.5">
          {options.map((option, optionIndex) => {
            const chosen = choice === option;
            const state = isRevealed
              ? option === answer
                ? 'correct'
                : chosen
                  ? 'wrong'
                  : undefined
              : undefined;
            return (
              <button
                key={`${option}-${optionIndex}`}
                type="button"
                role="radio"
                aria-checked={chosen}
                disabled={isRevealed}
                data-state={state}
                onClick={() => setSelected((previous) => ({ ...previous, [current]: option }))}
                className={cn(
                  'genui-option flex min-h-9 items-start gap-2.5 px-2.5 py-2 text-left',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-default',
                  state === 'correct' || state === 'wrong' ? 'font-medium' : 'text-foreground',
                )}
              >
                <span aria-hidden data-shape="round" className="genui-option-mark mt-0.5 size-4">
                  {state === 'wrong' ? (
                    <X className="size-3" strokeWidth={2.5} />
                  ) : chosen || state === 'correct' ? (
                    <Check className="size-3" strokeWidth={2.5} />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1 text-[12px]">{option}</span>
              </button>
            );
          })}
        </div>
        <div aria-live="polite" className="flex min-h-4 flex-col gap-1 text-[11.5px]">
          {isRevealed ? (
            <div className="genui-reveal flex flex-col gap-1">
              <span className={cn('font-medium', correct ? 'text-success' : 'text-danger')}>
                {validAnswer ? (correct ? t('quiz.correct') : t('quiz.incorrect', { answer })) : t('quiz.invalidAnswer')}
              </span>
              {propString(question, 'explanation') ? (
                <span className="leading-relaxed text-foreground-muted">{propString(question, 'explanation')}</span>
              ) : null}
              {!correct && propString(question, 'hint') ? (
                <span className="text-foreground-subtle">{propString(question, 'hint')}</span>
              ) : null}
            </div>
          ) : null}
        </div>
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
          onClick={() => go(-1)}
          className={NAV_BUTTON}
          aria-label={t('quiz.previous')}
        >
          <ChevronLeft aria-hidden className="size-3.5" /> {t('quiz.previous')}
        </button>
        {!isLast ? (
          <button
            type="button"
            onClick={() => go(1)}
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
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5" aria-label={propString(props, 'title') || t('flashcards.aria')}>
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
        data-flipped={flipped ? 'true' : 'false'}
        onClick={() => setFlipped((previous) => !previous)}
        className="genui-flashcard group min-h-32 w-full min-w-0 rounded-[var(--genui-radius)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <span className="genui-flashcard-inner min-h-32">
          <span
            data-face="front"
            aria-hidden={flipped || undefined}
            className="genui-flashcard-face flex min-h-32 min-w-0 flex-col items-start gap-2 rounded-[var(--genui-radius)] bg-surface p-3 shadow-[inset_0_0_0_1px_var(--genui-hairline,var(--border))]"
          >
            <GenUIVisual props={card} title={front} aspect="wide" className="w-full" />
            <span className="text-[10px] uppercase tracking-wide text-foreground-subtle">
              {t('flashcards.front')}
            </span>
            <span className="text-[13px] leading-relaxed text-foreground">{front}</span>
          </span>
          <span
            data-face="back"
            aria-hidden={!flipped || undefined}
            className="genui-flashcard-face flex min-h-32 min-w-0 flex-col items-start gap-2 rounded-[var(--genui-radius)] bg-surface p-3 shadow-[inset_0_0_0_1px_var(--genui-hairline,var(--border))]"
          >
            <span className="text-[10px] uppercase tracking-wide text-accent">
              {t('flashcards.back')}
            </span>
            <span className="text-[13px] leading-relaxed text-foreground">{back}</span>
          </span>
        </span>
      </button>
      <div aria-live="polite" className="sr-only">{flipped ? back : front}</div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => move(-1)} disabled={current === 0} className={NAV_BUTTON} aria-label={t('flashcards.previous')}>
          <ChevronLeft aria-hidden className="size-3.5" /> {t('flashcards.previous')}
        </button>
        <button type="button" onClick={() => setFlipped((previous) => !previous)} className={NAV_BUTTON} aria-label={flipped ? t('flashcards.showFront') : t('flashcards.showBack')}>
          <RotateCcw aria-hidden className="size-3.5" /> {t('flashcards.flip')}
        </button>
        <button type="button" onClick={() => move(1)} disabled={current === cards.length - 1} className={NAV_BUTTON} aria-label={t('flashcards.next')}>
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
  const [direction, setDirection] = useState<PanelDirection>('next');
  const loop = propBool(props, 'loop', true);

  if (!items.length) return null;
  const current = Math.min(index, items.length - 1);
  const item = items[current];
  const title = propString(item, 'title');
  const move = (delta: number) => {
    setDirection(delta > 0 ? 'next' : 'prev');
    setIndex((previous) => {
      const next = previous + delta;
      if (next < 0) return loop ? items.length - 1 : 0;
      if (next >= items.length) return loop ? 0 : items.length - 1;
      return next;
    });
  };
  const goTo = (dot: number) => {
    if (dot === current) return;
    setDirection(dot > current ? 'next' : 'prev');
    setIndex(dot);
  };

  return (
    <section
      role="region"
      aria-roledescription="carousel"
      aria-label={propString(props, 'title') || t('carousel.aria')}
      className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] font-semibold text-foreground">{propString(props, 'title') || t('carousel.aria')}</span>
        <span className="text-[11px] tabular-nums text-foreground-subtle">
          {t('carousel.progress', { current: current + 1, total: items.length })}
        </span>
      </div>
      <div aria-live="polite" className="min-w-0 overflow-hidden">
        <div key={current} data-genui-dir={direction} className="genui-panel-enter flex min-w-0 flex-col gap-2">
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
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-0.5" role="group" aria-label={t('carousel.dots')}>
          {items.map((_, dot) => (
            <button
              key={dot}
              type="button"
              aria-label={t('carousel.goTo', { index: dot + 1 })}
              aria-current={dot === current ? 'true' : undefined}
              onClick={() => goTo(dot)}
              className="ui-btn-capsule-hover flex size-6 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <span
                aria-hidden
                className={cn(
                  'h-1.5 rounded-full transition-all duration-200 motion-reduce:transition-none',
                  dot === current ? 'w-4 bg-accent shadow-[0_0_10px_var(--ui-accent-shadow)]' : 'w-1.5 bg-border-strong',
                )}
              />
            </button>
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
  const [direction, setDirection] = useState<PanelDirection>('next');
  if (!panels.length) return null;
  const current = Math.min(step, panels.length - 1);
  const stepLabel = propString(props, 'stepLabel');
  const go = (next: number) => {
    if (next === current) return;
    setDirection(next > current ? 'next' : 'prev');
    setStep(next);
  };

  return (
    <section className="genui-card genui-reveal genui-pad flex min-w-0 flex-col gap-2.5" aria-label={propString(props, 'title') || t('walkthrough.aria')}>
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
            onClick={() => go(index)}
            className={cn(
              'genui-step-pill min-h-8 px-2.5 text-[11.5px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              index === current ? 'text-foreground' : 'text-foreground-muted hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="min-w-0 overflow-hidden">
        <div key={current} data-genui-dir={direction} className="genui-panel-enter min-w-0">
          {panels[current]}
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={() => go(Math.max(0, current - 1))} disabled={current === 0} className={NAV_BUTTON} aria-label={t('walkthrough.previous')}>
          <ChevronLeft aria-hidden className="size-3.5" /> {t('walkthrough.previous')}
        </button>
        <button type="button" onClick={() => go(Math.min(panels.length - 1, current + 1))} disabled={current === panels.length - 1} className={NAV_BUTTON} aria-label={t('walkthrough.next')}>
          {t('walkthrough.next')} <ChevronRight aria-hidden className="size-3.5" />
        </button>
      </div>
    </section>
  );
}
