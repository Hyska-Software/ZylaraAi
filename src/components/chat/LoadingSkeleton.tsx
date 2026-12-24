import { useTranslation } from 'react-i18next';

import { cn } from '@/lib/utils';

/** Placeholder shown while a conversation is being loaded. */
export function LoadingSkeleton({ wide = false }: { wide?: boolean }) {
  const { t } = useTranslation('chat');
  const delay = (index: number) => ({ animationDelay: `${index * 110}ms` });

  return (
    <div
      className={cn(
        'mx-auto w-full py-8',
        wide ? 'max-w-7xl px-3 sm:px-6' : 'max-w-3xl px-6',
      )}
      role="status"
      aria-label={t('loading.aria')}
    >
      <div aria-hidden className="flex flex-col gap-7">
        <div className="flex justify-end">
          <div
            className="ui-chat-skeleton h-12 w-2/5 rounded-3xl rounded-tr-lg"
            style={delay(0)}
          />
        </div>

        <div className="flex items-start gap-3">
          <div className="ui-chat-skeleton size-6 shrink-0 rounded-full" style={delay(1)} />
          <div className="flex-1 space-y-2.5 pt-0.5">
            <div
              className="ui-chat-skeleton h-8 w-36 rounded-full"
              style={delay(2)}
            />
            <div
              className="ui-chat-skeleton h-3.5 w-11/12 rounded-md"
              style={delay(3)}
            />
            <div
              className="ui-chat-skeleton h-3.5 w-10/12 rounded-md"
              style={delay(4)}
            />
            <div
              className="ui-chat-skeleton h-3.5 w-7/12 rounded-md"
              style={delay(5)}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <div
            className="ui-chat-skeleton h-10 w-1/3 rounded-3xl rounded-tr-lg"
            style={delay(2)}
          />
        </div>

        <div className="flex items-start gap-3">
          <div className="ui-chat-skeleton size-6 shrink-0 rounded-full" style={delay(3)} />
          <div className="flex-1 space-y-2.5 pt-0.5">
            <div className="ui-chat-skeleton h-8 w-28 rounded-full" style={delay(4)} />
            <div
              className="ui-chat-skeleton h-3.5 w-10/12 rounded-md"
              style={delay(5)}
            />
            <div
              className="ui-chat-skeleton h-3.5 w-9/12 rounded-md"
              style={delay(6)}
            />
          </div>
        </div>
      </div>

      <span className="sr-only">{t('loading.text')}</span>
    </div>
  );
}
