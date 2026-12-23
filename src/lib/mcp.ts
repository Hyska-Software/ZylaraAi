/**
 * Helpers for MCP wire names (`mcp__<server>__<tool>`).
 *
 * The backend sanitizes both parts, so the parsed value is a display fallback;
 * when a structured `{kind:"mcp"}` presentation exists it carries the canonical
 * server/tool names.
 */

export interface ParsedMcpWireName {
  server: string;
  tool: string;
}

export function parseMcpWireName(name: string): ParsedMcpWireName | null {
  if (!name.startsWith('mcp__')) return null;
  const rest = name.slice('mcp__'.length);
  const separator = rest.indexOf('__');
  if (separator <= 0 || separator + 2 >= rest.length) return null;
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) };
}

export function isMcpToolName(name: string): boolean {
  return parseMcpWireName(name) !== null;
}

/** Human `server · tool` label, falling back to the raw wire name. */
export function mcpToolDisplay(name: string): string {
  const parsed = parseMcpWireName(name);
  return parsed ? `${parsed.server} · ${parsed.tool}` : name;
}
