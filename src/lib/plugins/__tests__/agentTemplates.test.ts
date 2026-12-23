import { describe, expect, it } from 'vitest';

import {
  normalizePluginTemplateCapabilities,
  pluginAgentTemplates,
  templateCapabilities,
} from '@/lib/agentTemplates';
import type { PluginTemplateView } from '@/lib/plugins/types';

function templateView(overrides: Partial<PluginTemplateView> = {}): PluginTemplateView {
  return {
    key: 'com.acme.templates:reviewer',
    pluginId: 'com.acme.templates',
    pluginName: 'Templates',
    id: 'reviewer',
    name: 'Reviewer',
    description: 'Reviews code',
    role: 'Code reviewer',
    instructions: 'Review carefully',
    starters: ['Review this'],
    capabilities: {},
    ...overrides,
  };
}

describe('plugin template capabilities', () => {
  it('maps historical snake_case keys and camelCase to AgentCapabilities', () => {
    const mapped = normalizePluginTemplateCapabilities({
      web_search: false,
      file_access: true,
      code_execution: false,
      shared_memory: false,
      skills_write: false,
      create_agents: false,
      computer_use: false,
      screen_capture: false,
      browser_use: false,
      docker_execution: false,
      tools: ['read_file'],
      skills: null,
      mcp_servers: ['github'],
    });
    expect(mapped).toEqual({
      shellExecution: false,
      webSearch: false,
      fileAccess: true,
      codeExecution: false,
      sharedMemory: false,
      skillsWrite: false,
      createAgents: false,
      computerUse: false,
      screenCapture: false,
      browserUse: false,
      dockerExecution: false,
      tools: ['read_file'],
      skills: null,
      mcpServers: ['github'],
    });

    expect(
      normalizePluginTemplateCapabilities({
        webSearch: false,
        codeExecution: true,
        delegation: false,
      }),
    ).toMatchObject({ webSearch: false, codeExecution: true, delegation: false });
  });

  it('never grants shellExecution and ignores unknown or invalid keys', () => {
    const mapped = normalizePluginTemplateCapabilities({
      shell_execution: true,
      shellExecution: true,
      web_search: 'yes',
      tools: [1, 'read_file', null],
      unknown_key: true,
      composio: { enabled: true },
    });
    expect(mapped.shellExecution).toBe(false);
    expect(mapped).not.toHaveProperty('webSearch');
    expect(mapped).not.toHaveProperty('unknown_key');
    expect(mapped).not.toHaveProperty('composio');
    expect(mapped.tools).toEqual(['read_file']);
  });

  it('applies the normalized capabilities to plugin gallery templates', () => {
    const [template] = pluginAgentTemplates([
      templateView({
        capabilities: {
          code_execution: false,
          file_access: false,
          shell_execution: true,
          tools: [],
        },
      }),
    ]);
    expect(template?.capabilities).toMatchObject({
      codeExecution: false,
      fileAccess: false,
      shellExecution: false,
      tools: [],
    });
    const merged = templateCapabilities(template!);
    expect(merged.codeExecution).toBe(false);
    expect(merged.shellExecution).toBe(false);
    expect(merged.webSearch).toBe(true);
  });
});
