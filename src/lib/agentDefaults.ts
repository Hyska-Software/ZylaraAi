import type { AgentCapabilities } from './types';

/**
 * Factory defaults for every new persona, whether created by the user or by
 * another agent. Mirrors `AgentCapabilities::default()` in Rust.
 */
export const DEFAULT_AGENT_CAPABILITIES: AgentCapabilities = {
  webSearch: true,
  fileAccess: true,
  codeExecution: true,
  shellExecution: false,
  delegation: true,
  automation: true,
  sharedMemory: true,
  skillsWrite: true,
  createAgents: true,
  computerUse: true,
  screenCapture: true,
  browserUse: true,
  dockerExecution: true,
  skills: null,
  tools: null,
  mcpServers: null,
  // Mirrors `None` in Rust: inherit every active Composio connection.
  // `enabled: false` is the explicit opt-out.
  composio: {
    enabled: true,
    toolkits: null,
    tools: null,
    connections: {},
    sandbox: false,
  },
};
