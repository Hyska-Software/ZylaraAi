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
  it('declara as quatro superfícies no contrato', () => {
    expect(GENUI_SURFACES).toEqual(['chat', 'code', 'agent', 'agent_bubble']);
    expect(GENUI_CONTRACT.surfaces.default).toEqual(['chat', 'code', 'agent', 'agent_bubble']);
    expect(GENUI_CONTRACT.surfaces.catalogs?.agent_bubble).toEqual([
      'stack',
      'actions',
      'choices',
      'checklist',
      'progress',
      'stat',
      'agentActionCard',
    ]);
  });

  for (const [type, props] of Object.entries(AGENT_ONLY)) {
    it(`aceita ${type} no layout de Agentes`, () => {
      const result = parseGenUI(source(type, props), { surface: 'agent' });
      expect(result.error).toBeNull();
      expect(result.warnings).toEqual([]);
      expect(result.spec?.components[0].type).toBe(type);
    });

    it(`rejeita ${type} fora do layout de Agentes`, () => {
      for (const surface of ['chat', 'code', 'agent_bubble'] as const) {
        const result = parseGenUI(source(type, props), { surface });
        expect(result.spec).toBeNull();
        expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('ui.surface-unavailable');
      }
    });
  }

  it('mantém componentes universais disponíveis nas superfícies legadas', () => {
    const universal = source('badge', { label: 'novo' });
    for (const surface of ['chat', 'code', 'agent'] as const) {
      expect(parseGenUI(universal, { surface }).error).toBeNull();
    }
    expect(parseGenUI(universal, { surface: 'agent_bubble' }).spec).toBeNull();
  });

  it('mantém apenas o catálogo compacto no formato em bolhas do Agente', () => {
    for (const [type, props] of Object.entries({
      stack: { children: [] },
      actions: { items: [{ label: 'Revisar', prompt: 'Revise.' }] },
      choices: { options: [{ label: 'A' }, { label: 'B' }], submitLabel: 'Enviar' },
      checklist: { items: [{ label: 'Etapa', status: 'done' }] },
      progress: { value: 40, max: 100, label: 'Andamento' },
      stat: { label: 'Receita', value: 'R$ 1 mi' },
      agentActionCard: { title: 'Tarefa programada' },
    })) {
      const result = parseGenUI(source(type, props), { surface: 'agent_bubble' });
      expect(result.error, type).toBeNull();
    }
    for (const [type, props] of Object.entries({
      card: { title: 'Painel' },
      chart: { type: 'bar', data: [{ label: 'A', value: 1 }, { label: 'B', value: 2 }] },
      diagram: { source: 'graph TD; A-->B' },
      routineCard: { title: 'Rotina', schedule: 'daily' },
      quote: { text: 'Citação' },
    })) {
      const result = parseGenUI(source(type, props), { surface: 'agent_bubble' });
      expect(result.spec, type).toBeNull();
      expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('ui.surface-unavailable');
    }
  });

  it('aceita o novo agentActionCard no Agente legado e no formato em bolhas', () => {
    const action = source('agentActionCard', {
      eyebrow: 'Tarefa programada',
      title: 'Alerta vermelho',
      description: 'Avisa quando houver alerta.',
      icon: 'calendar',
    });
    for (const surface of ['agent', 'agent_bubble'] as const) {
      const result = parseGenUI(action, { surface });
      expect(result.error).toBeNull();
      expect(result.spec?.components[0].type).toBe('agentActionCard');
    }
    for (const surface of ['chat', 'code'] as const) {
      expect(parseGenUI(action, { surface }).spec).toBeNull();
    }
  });

  it('usa chat como superfície padrão', () => {
    expect(parseGenUI(source('taskBoard', AGENT_ONLY.taskBoard)).spec).toBeNull();
  });
});
