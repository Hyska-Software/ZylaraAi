/**
 * Contract parity for the renderer projection.
 *
 * The Rust side asserts `contract_generated.rs` against the JSON at test time;
 * before this file the TypeScript projection (`src/lib/plugins/contract.ts` and
 * the icon allowlist) had no equivalent guard, so a new slot, limit or icon in
 * `data/plugin-contract.json` could be silently ignored by the host.
 */
import { describe, expect, it } from 'vitest';

import rawContract from '@data/plugin-contract.json';
import {
  PLUGIN_COMPONENT_IDS,
  PLUGIN_ICON_NAMES,
  PLUGIN_LAYOUTS,
  PLUGIN_LIMITS,
  PLUGIN_PERMISSIONS,
  PLUGIN_SLOT_IDS,
  PLUGIN_UI_LIMITS,
} from '@/lib/plugins/contract';
import { PLUGIN_ICONS } from '@/lib/plugins/icons';

describe('plugin contract parity', () => {
  it('projects every slot and component id', () => {
    expect(PLUGIN_SLOT_IDS).toEqual(rawContract.slots.map((slot) => slot.id));
    expect(PLUGIN_COMPONENT_IDS).toEqual(rawContract.components.map((component) => component.id));
  });

  it('projects permissions and layouts', () => {
    expect(PLUGIN_PERMISSIONS.map((permission) => permission.id)).toEqual(
      rawContract.permissions.map((permission) => permission.id),
    );
    expect(PLUGIN_LAYOUTS).toEqual(rawContract.layouts);
  });

  it('projects every declared limit', () => {
    expect(Object.keys(PLUGIN_LIMITS).sort()).toEqual(Object.keys(rawContract.limits).sort());
    expect(Object.keys(PLUGIN_UI_LIMITS).sort()).toEqual(Object.keys(rawContract.uiLimits).sort());
  });

  it('keeps the icon allowlist in sync with the contract', () => {
    expect([...PLUGIN_ICON_NAMES]).toEqual(rawContract.uiIcons);
    expect(Object.keys(PLUGIN_ICONS).sort()).toEqual([...rawContract.uiIcons].sort());
  });

  it('only advertises layouts the host knows', () => {
    for (const slot of rawContract.slots) {
      for (const layout of slot.layouts) expect(rawContract.layouts).toContain(layout);
    }
    for (const component of rawContract.components) {
      for (const layout of component.layouts) expect(rawContract.layouts).toContain(layout);
    }
  });
});
