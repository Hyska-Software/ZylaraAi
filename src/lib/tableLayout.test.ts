import { describe, expect, it } from 'vitest';
import { tableColumnLayout } from './tableLayout';

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

describe('tableColumnLayout', () => {
  it('returns an empty layout for tables without columns', () => {
    expect(tableColumnLayout([])).toEqual({ columns: 0, widths: [] });
    expect(tableColumnLayout([[]])).toEqual({ columns: 0, widths: [] });
  });

  it('gives a single column the full width', () => {
    expect(tableColumnLayout([['only']])).toEqual({ columns: 1, widths: [100] });
  });

  it('balances a short label column against a long content column', () => {
    const layout = tableColumnLayout([
      ['Camada', 'Tecnologia'],
      ['Shell desktop', 'Tauri 2 (Rust), janela frameless com titlebar própria'],
      ['Markdown', 'react-markdown + remark-gfm (tabelas, task lists, notas de rodapé, autolinks)'],
      ['Persistência', 'SQLite (zylara.db) + arquivos em attachments/ e artifacts/'],
    ]);

    expect(layout.columns).toBe(2);
    expect(layout.widths).toHaveLength(2);
    expect(sum(layout.widths)).toBeCloseTo(100, 1);
    expect(Math.min(...layout.widths)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...layout.widths)).toBeLessThanOrEqual(72);
    expect(layout.widths[1]).toBeGreaterThan(layout.widths[0]);
  });

  it('keeps every column of a four-column table inside the floor and ceiling', () => {
    const layout = tableColumnLayout([
      ['#', 'Decisão', 'Alternativa descartada', 'Motivo'],
      ['1', 'Harness em Rust', 'Loop no renderer', 'streaming robusto, cancelamento, persistência atômica'],
      ['2', 'SQLite', 'arquivos JSON por conversa', 'consultas, integridade, busca'],
      ['3', 'Catálogo gerado no build (fallback offline comitado)', 'hardcode manual', '120+ modelos, dados voláteis'],
      ['4', 'UI generativa declarativa', 'React dinâmico via eval', 'segurança e determinismo'],
    ]);

    expect(layout.columns).toBe(4);
    expect(sum(layout.widths)).toBeCloseTo(100, 1);
    expect(Math.min(...layout.widths)).toBeGreaterThanOrEqual(12);
    expect(Math.max(...layout.widths)).toBeLessThanOrEqual(45);
    expect(layout.widths[0]).toBeLessThan(layout.widths[1]);
    expect(layout.widths[3]).toBeGreaterThan(layout.widths[2]);
  });

  it('caps one very long cell so it cannot monopolize the table', () => {
    const layout = tableColumnLayout([['A', 'x'.repeat(400)], ['B', 'short']]);

    expect(layout.widths[1]).toBeLessThanOrEqual(72);
    expect(sum(layout.widths)).toBeCloseTo(100, 1);
  });

  it('respects an explicit column count for ragged rows', () => {
    const layout = tableColumnLayout([['A', 'B', 'C']], 4);

    expect(layout.columns).toBe(4);
    expect(layout.widths).toHaveLength(4);
    expect(sum(layout.widths)).toBeCloseTo(100, 1);
    expect(Math.min(...layout.widths)).toBeGreaterThanOrEqual(12);
  });
});
