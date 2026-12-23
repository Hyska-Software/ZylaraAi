import { describe, expect, it } from 'vitest';

import { isMcpToolName, mcpToolDisplay, parseMcpWireName } from '@/lib/mcp';

describe('MCP wire-name helpers', () => {
  it('parses sanitized server and tool names', () => {
    expect(parseMcpWireName('mcp__file_system__read_file')).toEqual({
      server: 'file_system',
      tool: 'read_file',
    });
    expect(mcpToolDisplay('mcp__file_system__read_file')).toBe('file_system · read_file');
  });

  it('rejects malformed or non-MCP names', () => {
    expect(parseMcpWireName('read_file')).toBeNull();
    expect(parseMcpWireName('mcp__only_server')).toBeNull();
    expect(parseMcpWireName('mcp__server__')).toBeNull();
    expect(parseMcpWireName('mcp____tool')).toBeNull();
    expect(isMcpToolName('mcp__')).toBe(false);
    expect(mcpToolDisplay('read_file')).toBe('read_file');
  });

  it('keeps extra separators inside the tool part', () => {
    expect(parseMcpWireName('mcp__srv__a__b')).toEqual({ server: 'srv', tool: 'a__b' });
  });
});
