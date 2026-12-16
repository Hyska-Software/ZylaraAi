// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '../uiStore';

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({ agentDepartmentOrder: [] });
});

describe('uiStore — Agentes department group order', () => {
  it('starts empty so departments keep their alphabetical factory order', () => {
    expect(useUiStore.getState().agentDepartmentOrder).toEqual([]);
  });

  it('normalizes the stored order: trims keys, dedupes and drops invalid entries', () => {
    useUiStore.getState().setAgentDepartmentOrder([
      ' Quality ',
      'Data',
      'Quality',
      '',
      42 as unknown as string,
      'Engenharia',
    ]);

    expect(useUiStore.getState().agentDepartmentOrder).toEqual([
      'Quality',
      'Data',
      'Engenharia',
    ]);
  });

  it('persists the order in localStorage and rehydrates it', async () => {
    useUiStore.getState().setAgentDepartmentOrder(['Quality', 'Data']);
    const stored = JSON.parse(localStorage.getItem('zylara.ui') ?? '{}');
    expect(stored.state?.agentDepartmentOrder).toEqual(['Quality', 'Data']);

    stored.state.agentDepartmentOrder = ['Data', 'Quality'];
    localStorage.setItem('zylara.ui', JSON.stringify(stored));
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState().agentDepartmentOrder).toEqual(['Data', 'Quality']);
  });

  it('sanitizes malformed persisted values on rehydrate', async () => {
    localStorage.setItem(
      'zylara.ui',
      JSON.stringify({
        state: { agentDepartmentOrder: [' Data ', 7, 'Data', ''] },
        version: 0,
      }),
    );

    await useUiStore.persist.rehydrate();

    expect(useUiStore.getState().agentDepartmentOrder).toEqual(['Data']);
  });
});
