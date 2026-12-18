import { describe, expect, it } from 'vitest';

import { DEFAULT_AGENT_CAPABILITIES } from './agentDefaults';
import {
  AGENT_TEMPLATES,
  TEMPLATE_TOOLS,
  localizedAgentTemplate,
  pluginAgentTemplates,
  templateCapabilities,
} from './agentTemplates';
import { AGENT_TOOL_OPTIONS } from './agentToolOptions';
import type { AgentCapabilities } from './types';

const KNOWN_TOOLS = new Set(AGENT_TOOL_OPTIONS.map((option) => option.name));
const BOOLEAN_CAPABILITIES = [
  'webSearch',
  'fileAccess',
  'codeExecution',
  'shellExecution',
  'delegation',
  'automation',
  'sharedMemory',
  'skillsWrite',
  'createAgents',
  'computerUse',
  'screenCapture',
  'browserUse',
  'dockerExecution',
] as const satisfies ReadonlyArray<keyof AgentCapabilities>;

describe('bundled agent templates', () => {
  it('defines eight unique roles with valid explicit tool allowlists', () => {
    expect(AGENT_TEMPLATES).toHaveLength(8);
    expect(new Set(AGENT_TEMPLATES.map((template) => template.id)).size).toBe(8);

    for (const group of Object.values(TEMPLATE_TOOLS)) {
      for (const name of group) expect(KNOWN_TOOLS.has(name)).toBe(true);
    }
    for (const template of AGENT_TEMPLATES) {
      const capabilities = templateCapabilities(template);
      expect(capabilities.tools?.length).toBeGreaterThan(0);
      for (const name of capabilities.tools ?? []) expect(KNOWN_TOOLS.has(name)).toBe(true);
    }
    for (const name of ['run_command', 'run_checks', 'job_list', 'job_output', 'job_kill']) {
      expect(AGENT_TOOL_OPTIONS.find((tool) => tool.name === name)?.groupKey).toBe(
        'editor.toolGroups.terminal',
      );
    }
  });

  it('only narrows factory capabilities and matches each role profile', () => {
    expect(DEFAULT_AGENT_CAPABILITIES.shellExecution).toBe(false);
    const byId = new Map(AGENT_TEMPLATES.map((template) => [template.id, template]));
    for (const template of AGENT_TEMPLATES) {
      const capabilities = templateCapabilities(template);
      for (const key of BOOLEAN_CAPABILITIES) {
        expect(capabilities[key]).toBe(
          template.capabilities?.[key] ?? DEFAULT_AGENT_CAPABILITIES[key],
        );
        if (capabilities[key]) expect(DEFAULT_AGENT_CAPABILITIES[key]).toBe(true);
      }
      expect(BOOLEAN_CAPABILITIES.some((key) => !capabilities[key])).toBe(true);
    }

    const researcher = templateCapabilities(byId.get('researcher')!);
    expect(researcher.webSearch).toBe(true);
    expect(researcher.codeExecution).toBe(false);
    expect(researcher.shellExecution).toBe(false);
    expect(researcher.tools).toContain('fetch_url');

    const reviewer = templateCapabilities(byId.get('reviewer')!);
    expect(reviewer.webSearch).toBe(false);
    expect(reviewer.codeExecution).toBe(true);
    expect(reviewer.shellExecution).toBe(false);
    expect(reviewer.tools).not.toContain('write_file');

    const engineer = templateCapabilities(byId.get('engineer')!);
    expect(engineer.shellExecution).toBe(false);
    expect(engineer.tools).toContain('run_command');
    expect(engineer.tools).toContain('run_checks');
    expect(engineer.tools).toContain('edit_file');

    for (const id of ['researcher', 'reviewer', 'analyst', 'support']) {
      expect(byId.get(id)?.permissionMode).toBe('read_only');
    }
    expect(byId.get('assistant')?.memoryEnabled).toBe(true);
    expect(byId.get('engineer')?.permissionMode).toBe('edit');
  });

  it('does not let plugin templates enable shell execution', () => {
    const [plugin] = pluginAgentTemplates([
      {
        key: 'example:shell',
        pluginId: 'example',
        pluginName: 'Example',
        id: 'shell',
        name: 'Shell agent',
        description: '',
        role: 'Engineer',
        instructions: '',
        starters: [],
        capabilities: { shellExecution: true, tools: ['run_command'] },
      },
    ]);

    expect(templateCapabilities(plugin!).shellExecution).toBe(false);
    expect(templateCapabilities(plugin!).tools).toContain('run_command');
  });

  it('resolves complete localized text and profile metadata', () => {
    for (const template of AGENT_TEMPLATES) {
      const localized = localizedAgentTemplate(template);
      expect(localized.name.length).toBeGreaterThan(0);
      expect(localized.role.length).toBeGreaterThan(0);
      expect(localized.description.length).toBeGreaterThan(0);
      expect(localized.instructions.length).toBeGreaterThan(0);
      expect(localized.starters).toHaveLength(2);
      expect(localized.template ?? null).toBeNull();
      expect(['read_only', 'review', 'edit', 'autonomous']).toContain(localized.permissionMode);
    }
  });
});
