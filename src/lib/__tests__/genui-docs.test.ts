/**
 * Garante que a documentação da UI generativa não saia de sincronia:
 * - todo exemplo ```ui de docs/GENUI.md é válido e não gera avisos de design;
 * - todo componente, regra e ícone do contrato está documentado;
 * - os exemplos canônicos usados pelo system prompt são válidos.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GENUI_COMPONENTS,
  GENUI_CONTRACT,
  GENUI_ICONS,
  parseGenUI,
} from '@/lib/genui';

const doc = readFileSync('docs/GENUI.md', 'utf8');

interface DocUiBlock {
  code: string;
  surface?: 'chat' | 'code' | 'agent';
}

function uiBlocks(markdown: string): DocUiBlock[] {
  const blocks: DocUiBlock[] = [];
  const pattern = /```ui\r?\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null = pattern.exec(markdown);
  while (match) {
    const before = markdown.slice(Math.max(0, match.index - 200), match.index);
    const marker = /<!--\s*surface:\s*(chat|code|agent)\s*-->\s*$/.exec(before);
    blocks.push({ code: match[1], surface: marker?.[1] as DocUiBlock['surface'] });
    match = pattern.exec(markdown);
  }
  return blocks;
}

describe('docs/GENUI.md', () => {
  const blocks = uiBlocks(doc);

  it('tem exemplos ```ui suficientes', () => {
    expect(blocks.length).toBeGreaterThanOrEqual(3);
  });

  for (const [index, { code, surface }] of blocks.entries()) {
    it(`exemplo ${index + 1} é válido e sem avisos`, () => {
      const result = parseGenUI(code, { surface });
      expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual([]);
      expect(result.warnings.map((warning) => warning.code)).toEqual([]);
      expect(result.spec).not.toBeNull();
    });
  }

  it('documenta todos os componentes do contrato', () => {
    for (const component of GENUI_COMPONENTS) {
      expect(doc).toContain(`\`${component.type}\``);
    }
  });

  it('documenta todas as regras de design do contrato', () => {
    for (const rule of GENUI_CONTRACT.rules) {
      expect(doc).toContain(rule.id);
    }
  });

  it('documenta todos os ícones das ações', () => {
    for (const icon of GENUI_ICONS) {
      expect(doc).toContain(icon);
    }
  });

  it('aponta o contrato como fonte única', () => {
    expect(doc).toContain('data/genui-contract.json');
    expect(doc).toContain('data/genui-fixtures.json');
    expect(doc).toContain('validate_ui');
  });

  it('o exemplo "Ruim" realmente é inválido pelo motivo documentado', () => {
    const section = doc.slice(doc.search(/### 12\.\d+ Ruim/));
    const match = /```json\r?\n([\s\S]*?)```/.exec(section);
    expect(match).not.toBeNull();
    const result = parseGenUI(match?.[1] ?? '');
    expect(result.spec).toBeNull();
    const errors = result.diagnostics
      .filter((diagnostic) => diagnostic.severity === 'error')
      .map((diagnostic) => diagnostic.code);
    expect(errors).toEqual(['ui.action-invalid']);
    expect(result.warnings).toEqual([]);
  });
});

describe('exemplos canônicos do system prompt', () => {
  for (const [file, surface] of [
    ['data/genui-example.json', 'chat'],
    ['data/genui-example-minimal.json', 'chat'],
    ['data/genui-example-interactive.json', 'chat'],
    ['data/genui-example-agents.json', 'agent'],
  ] as const) {
    it(`${file} é válido e sem avisos`, () => {
      const result = parseGenUI(readFileSync(file, 'utf8'), { surface });
      expect(result.error).toBeNull();
      expect(result.warnings).toEqual([]);
    });
  }
});
