import { describe, expect, it } from 'vitest';

import {
  isAgentBubbleFormatEnabled,
  isAgentStepViewerEnabled,
  splitAgentContentSegments,
} from './agentConversation';

describe('isAgentBubbleFormatEnabled', () => {
  it('defaults to the bubble format when the setting is absent', () => {
    expect(isAgentBubbleFormatEnabled(undefined)).toBe(true);
    expect(isAgentBubbleFormatEnabled({})).toBe(true);
  });

  it('only disables the format when explicitly turned off', () => {
    expect(isAgentBubbleFormatEnabled({ agentBubbleMessagesEnabled: false })).toBe(false);
    expect(isAgentBubbleFormatEnabled({ agentBubbleMessagesEnabled: true })).toBe(true);
  });
});

describe('isAgentStepViewerEnabled', () => {
  it('defaults to off when the setting is absent', () => {
    expect(isAgentStepViewerEnabled(undefined)).toBe(false);
    expect(isAgentStepViewerEnabled({})).toBe(false);
  });

  it('only enables the detailed Agents timeline on an explicit true', () => {
    expect(isAgentStepViewerEnabled({ agentStepViewerEnabled: false })).toBe(false);
    expect(isAgentStepViewerEnabled({ agentStepViewerEnabled: true })).toBe(true);
  });

  it('does not reuse the Chat detailed-steps preference', () => {
    const chatDetailed = {
      detailedAgentStepsEnabled: true,
      agentStepViewerEnabled: undefined,
    };
    expect(isAgentStepViewerEnabled(chatDetailed)).toBe(false);
  });
});

describe('splitAgentContentSegments', () => {
  it('keeps plain Markdown in one segment', () => {
    expect(splitAgentContentSegments('**Pronto.**\n\nResposta final.')).toEqual([
      { kind: 'markdown', content: '**Pronto.**\n\nResposta final.' },
    ]);
  });

  it('separates a top-level ui fence from surrounding prose', () => {
    const source = [
      'Pronto, tarefa criada.',
      '',
      '```ui',
      '{"components":[{"type":"agentActionCard","props":{"title":"Alerta"}}]}',
      '```',
      '',
      'Aviso ativo até amanhã.',
    ].join('\n');
    expect(splitAgentContentSegments(source)).toEqual([
      { kind: 'markdown', content: 'Pronto, tarefa criada.' },
      {
        kind: 'ui',
        content: '{"components":[{"type":"agentActionCard","props":{"title":"Alerta"}}]}',
      },
      { kind: 'markdown', content: 'Aviso ativo até amanhã.' },
    ]);
  });

  it('does not split a ui fence nested inside another code fence', () => {
    const source = [
      'Exemplo:',
      '```markdown',
      '```ui',
      '{"components":[]}',
      '```',
      '```',
    ].join('\n');
    expect(splitAgentContentSegments(source)).toEqual([
      { kind: 'markdown', content: source },
    ]);
  });

  it('supports tilde fences and case-insensitive ui info strings', () => {
    const source = 'Antes\n~~~UI\n{"components":[]}\n~~~\nDepois';
    expect(splitAgentContentSegments(source)).toEqual([
      { kind: 'markdown', content: 'Antes' },
      { kind: 'ui', content: '{"components":[]}' },
      { kind: 'markdown', content: 'Depois' },
    ]);
  });

  it('keeps an unclosed ui fence as Markdown for the normal code fallback', () => {
    const source = 'Pronto.\n```ui\n{"components":[]}';
    expect(splitAgentContentSegments(source)).toEqual([
      { kind: 'markdown', content: source },
    ]);
  });

  it('drops empty UI blocks and empty prose whitespace', () => {
    const source = '```ui\n   \n```';
    expect(splitAgentContentSegments(source)).toEqual([]);
  });
});
