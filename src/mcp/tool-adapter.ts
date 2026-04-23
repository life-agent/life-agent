/**
 * MCP Tool Adapter
 *
 * Utilities for converting between MCP tool format and Life Agent tool format.
 */

import type { Tool } from '../types.js';
import type { MCPClientManager } from './manager.js';
import {
  buildMcpToolName,
  isMcpToolName,
  parseMcpToolName,
} from './manager.js';

export { buildMcpToolName, isMcpToolName, parseMcpToolName };

/**
 * Create a Life Agent Tool that delegates to an MCP server.
 */
export function createMcpTool(
  serverName: string,
  mcpTool: import('@modelcontextprotocol/sdk/types.js').Tool,
  manager: MCPClientManager
): Tool {
  const fullName = buildMcpToolName(serverName, mcpTool.name);

  return {
    name: fullName,
    description: mcpTool.description || `${serverName} tool: ${mcpTool.name}`,
    parameters: mcpTool.inputSchema as {
      type: 'object';
      properties?: Record<string, unknown>;
      required?: string[];
    },
    execute: async (input, _context) => {
      const result = await manager.callTool(fullName, input);
      return {
        content: result as string,
      };
    },
  };
}
