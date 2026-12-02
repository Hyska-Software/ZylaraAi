// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { RAIL_ITEM_IDS, normalizeRailOrder, useUiStore } from '../uiStore';

beforeEach(() => {
  localStorage.clear();
  useUiStore.setState({
    railOrder: {
      code: normalizeRailOrder('code', RAIL_ITEM_IDS.code),
      agent: normalizeRailOrder('agent', RAIL_ITEM_IDS.agent),
    },
  });
});

describe('uiStore — compact activity bar order', () => {
  it('starts with the factory item order for both layouts', () => {
    expect(useUiStore.getState().railOrder.code).toEqual(RAIL_ITEM_IDS.code);
    expect(useUiStore.getState().railOrder.agent).toEqual(RAIL_ITEM_IDS.agent);
    expect(useUiStore.getState().railOrder.code).not.toEqual(RAIL_ITEM_IDS.agent);
  });

  it('drops unknown and duplicate ids and appends missing factory items', () => {
    const order = normalizeRailOrder('code', [
      'host:skills-code',
      'bogus',
      'host:skills-code',
      42,
      'action:settings',
    ]);

    expect(order.slice(0, 2)).toEqual(['host:skills-code', 'action:settings']);
    expect(new Set(order).size).toBe(order.length);
    expect(order).not.toContain('bogus');
    for (const id of RAIL_ITEM_IDS.code) expect(order).toContain(id);
  });

  it('persists an order independently for each layout', () => {
    useUiStore.getState().setRailOrder('agent', [
      'action:settings',
      'host:team-agent',
      'action:new-session',
    ]);

    expect(useUiStore.getState().railOrder.agent.slice(0, 3)).toEqual([
      'action:settings',
      'host:team-agent',
      'action:new-session',
    ]);
    expect(useUiStore.getState().railOrder.code).toEqual(RAIL_ITEM_IDS.code);
  });

  it('rehydrates a stored order and ignores stale ids', async () => {
    localStorage.setItem(
      'zylara.ui',
      JSON.stringify({
        state: {
          railOrder: {
            code: ['host:skills-code', 'host:skills-code', 'removed-plugin'],
            agent: [],
          },
        },
        version: 0,
      }),
    );

    await useUiStore.persist.rehydrate();

    const code = useUiStore.getState().railOrder.code;
    expect(code.slice(0, 2)).toEqual(['host:skills-code', 'action:new-session']);
    expect(code).not.toContain('removed-plugin');
    expect(new Set(code).size).toBe(code.length);
    expect(useUiStore.getState().railOrder.agent).toEqual(RAIL_ITEM_IDS.agent);
  });
});
