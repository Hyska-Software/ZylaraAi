import { describe, expect, it } from 'vitest';
import { GENUI_CONTRACT, GENUI_SURFACES, parseGenUI } from '@/lib/genui';

const AGENT_ONLY: Record<string, Record<string, unknown>> = {
  taskCard: { title: 'Revisar relatório', status: 'review' },
  taskBoard: { items: [{ title: 'Revisar', status: 'review' }] },
  handoffCard: { from: 'Líder', to: 'Revisor' },
  agentMessage: { from: 'Revisor', content: 'Dois erros encontrados' },
  routineCard: { title: 'Resumo diário', schedule: 'daily' },
  routineRuns: { runs: [{ at: '09:00', status: 'ok' }, { at: 'ontem', status: 'error' }] },
  appCall: { app: 'Gmail', status: 'done' },
  teamPulse: { agents: [{ name: 'Líder' }, { name: 'Revisor' }] },
};

function source(type: string, props: Record<string, unknown>): string {
  return JSON.stringify({ components: [{ type, props }] });
}

describe('superfícies da UI generativa', () => {
  it('declara as três superfícies no contrato', () => {
    expect(GENUI_SURFACES).toEqual(['chat', 'code', 'agent']);
    expect(GENUI_CONTRACT.surfaces.default).toEqual(['chat', 'code', 'agent']);
  });

  for (const [type, props] of Object.entries(AGENT_ONLY)) {
    it(`aceita ${type} no layout de Agentes`, () => {
      const result = parseGenUI(source(type, props), { surface: 'agent' });
      expect(result.error).toBeNull();
      expect(result.warnings).toEqual([]);
      expect(result.spec?.components[0].type).toBe(type);
    });

    it(`rejeita ${type} fora do layout de Agentes`, () => {
      for (const surface of ['chat', 'code'] as const) {
        const result = parseGenUI(source(type, props), { surface });
        expect(result.spec).toBeNull();
        expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('ui.surface-unavailable');
      }
    });
  }

  it('mantém componentes universais disponíveis em todas as superfícies', () => {
    const universal = source('badge', { label: 'novo' });
    for (const surface of ['chat', 'code', 'agent'] as const) {
      expect(parseGenUI(universal, { surface }).error).toBeNull();
    }
  });

  it('usa chat como superfície padrão', () => {
    expect(parseGenUI(source('taskBoard', AGENT_ONLY.taskBoard)).spec).toBeNull();
  });
});
