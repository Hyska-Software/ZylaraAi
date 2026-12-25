import type { Settings } from './types';

/**
 * The Agents layout defaults to the bubble conversation format. Only an
 * explicit `false` (the settings switch turned off) restores the previous
 * full-width transcript; legacy settings without the field use bubbles.
 */
export function isAgentBubbleFormatEnabled(
  settings: Pick<Settings, 'agentBubbleMessagesEnabled'> | null | undefined,
): boolean {
  return settings?.agentBubbleMessagesEnabled !== false;
}

/**
 * The Agents work timeline ("Worked for …") is an explicit opt-in, independent
 * from the Chat detailed-steps preference. Legacy settings without the field
 * stay quiet: only the working animation and progress updates are shown.
 */
export function isAgentStepViewerEnabled(
  settings: Pick<Settings, 'agentStepViewerEnabled'> | null | undefined,
): boolean {
  return settings?.agentStepViewerEnabled === true;
}

export interface AgentContentSegment {
  kind: 'markdown' | 'ui';
  content: string;
}

interface FenceOpening {
  char: '`' | '~';
  length: number;
  info: string;
}

function openingFence(line: string): FenceOpening | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const marker = match[1] ?? '';
  const info = (match[2] ?? '').trim();
  const char = marker[0] as '`' | '~';
  // A backtick fence's info string cannot contain another backtick (CommonMark).
  if (char === '`' && info.includes('`')) return null;
  return { char, length: marker.length, info };
}

function closesFence(line: string, opening: FenceOpening): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) return false;
  const marker = match[1] ?? '';
  return marker[0] === opening.char && marker.length >= opening.length;
}

function fenceLanguage(info: string): string {
  return info.split(/\s+/)[0]?.toLowerCase() ?? '';
}

/**
 * Splits assistant Markdown into top-level text and `ui` fenced blocks.
 *
 * The bubble format renders prose through `Markdown` and `ui` blocks as
 * standalone cards beside the bubble. Fences inside other code blocks are left
 * untouched. An unclosed `ui` fence stays as Markdown so the renderer can show
 * the same code fallback it always did.
 */
export function splitAgentContentSegments(content: string): AgentContentSegment[] {
  if (!content) return [];
  const lines = content.split(/\r?\n/);
  const segments: AgentContentSegment[] = [];
  let textLines: string[] = [];

  const flushText = () => {
    const text = textLines.join('\n').trim();
    if (text) segments.push({ kind: 'markdown', content: text });
    textLines = [];
  };

  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    const opening = openingFence(line);
    if (!opening) {
      textLines.push(line);
      index += 1;
      continue;
    }

    const language = fenceLanguage(opening.info);
    if (language !== 'ui') {
      // Preserve other fenced blocks whole and do not inspect their interior.
      textLines.push(line);
      index += 1;
      while (index < lines.length) {
        const inner = lines[index] ?? '';
        textLines.push(inner);
        index += 1;
        if (closesFence(inner, opening)) break;
      }
      continue;
    }

    // Look for the matching UI fence. If it never closes, keep the raw lines
    // in Markdown (the parser's own code fallback decides what to show).
    const body: string[] = [];
    let cursor = index + 1;
    let closed = false;
    while (cursor < lines.length) {
      const inner = lines[cursor] ?? '';
      if (closesFence(inner, opening)) {
        closed = true;
        cursor += 1;
        break;
      }
      body.push(inner);
      cursor += 1;
    }
    if (!closed) {
      textLines.push(...lines.slice(index));
      index = lines.length;
      break;
    }

    flushText();
    const source = body.join('\n').trim();
    if (source) segments.push({ kind: 'ui', content: source });
    index = cursor;
  }

  flushText();
  return segments;
}
