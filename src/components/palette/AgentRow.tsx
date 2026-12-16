import { AgentAvatar } from '@/components/agents/AgentAvatar';
import type { PaletteAgentResult } from '@/lib/palette/types';
import { cn } from '@/lib/utils';
import { HighlightedText } from './HighlightedText';

export interface AgentRowProps {
  id: string;
  result: PaletteAgentResult;
  active: boolean;
  onActivate: () => void;
  onExecute: () => void;
  refCallback?: (element: HTMLButtonElement | null) => void;
}

/** One agent destination inside the shared search listbox. */
export function AgentRow({
  id,
  result,
  active,
  onActivate,
  onExecute,
  refCallback,
}: AgentRowProps) {
  const { agent } = result;
  const subtitleFields = [
    ...(agent.role ? [{ text: agent.role, ranges: result.roleRanges }] : []),
    ...(result.descriptionRanges.length
      ? [{ text: agent.description, ranges: result.descriptionRanges }]
      : []),
    ...(result.departmentRanges.length
      ? [{ text: agent.department, ranges: result.departmentRanges }]
      : []),
  ];
  if (!subtitleFields.length && agent.description) {
    subtitleFields.push({ text: agent.description, ranges: [] });
  }

  return (
    <button
      ref={refCallback}
      id={id}
      type="button"
      role="option"
      aria-label={`${agent.name}, ${agent.role}`}
      aria-selected={active}
      aria-description={agent.description}
      tabIndex={-1}
      data-palette-active={active ? 'true' : undefined}
      onPointerMove={onActivate}
      onClick={onExecute}
      className={cn(
        'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left',
        'transition-colors duration-100',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        active ? 'bg-surface-hover' : 'hover:bg-surface-hover',
      )}
    >
      <AgentAvatar avatar={agent.avatar} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-foreground">
          <HighlightedText text={agent.name} ranges={result.nameRanges} />
        </span>
        {subtitleFields.length > 0 ? (
          <span className="mt-0.5 block truncate text-[11px] text-foreground-muted">
            {subtitleFields.map((field, index) => (
              <span key={`${field.text}-${index}`}>
                {index > 0 ? <span aria-hidden> · </span> : null}
                <HighlightedText text={field.text} ranges={field.ranges} />
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export default AgentRow;
