/**
 * MCP Client Manager
 *
 * Manages multiple MCP server connections and exposes their tools
 * as Life Agent Tools.
 */

import type { Tool } from '../types.js';
import { MCPClient } from './client.js';
import {
  expandServerConfigEnv,
  getDefaultMcpConfigPath,
  loadMcpConfig,
} from './config.js';
import {
  MCP_TOOL_PREFIX,
  MCP_TOOL_SEPARATOR,
  type McpConfig,
  type McpServerInfo,
} from './types.js';
import { createLogger, serializeError } from '../utils/logger.js';

export interface MCPClientManagerOptions {
  /** Agent root directory (for finding mcp.json) */
  rootDir: string;
  /** Optional explicit MCP config */
  mcpConfig?: McpConfig;
}

export class MCPClientManager {
  rootDir: string;
  private clients: Map<string, MCPClient> = new Map();
  private tools: Tool[] = [];
  private toolToServer: Map<string, string> = new Map(); // toolFullName -> serverName
  private logger = createLogger('MCP:Manager');

  constructor(options: MCPClientManagerOptions) {
    this.rootDir = options.rootDir;
  }

  /**
   * Initialize MCP connections.
   * Reads ~/.life/mcp.json and connects to all configured servers.
   */
  async initialize(): Promise<void> {
    const configPath = getDefaultMcpConfigPath(this.rootDir);
    const config = loadMcpConfig(configPath);

    if (!config) {
      this.logger.info('No MCP configuration found, skipping');
      return;
    }

    await this.connectServers(config);
  }

  /**
   * Disconnect all MCP servers.
   */
  async disconnectAll(): Promise<void> {
    this.logger.info(`Disconnecting ${this.clients.size} MCP server(s)`);

    const disconnections = Array.from(this.clients.values()).map((client) =>
      client.disconnect().catch((error) => {
        this.logger.warn(
          `Error disconnecting ${client.serverName}:`,
          serializeError(error)
        );
      })
    );

    await Promise.all(disconnections);
    this.clients.clear();
    this.tools = [];
    this.toolToServer.clear();
  }

  /**
   * Get all MCP tools from all connected servers.
   */
  getTools(): Tool[] {
    return [...this.tools];
  }

  /**
   * Get instructions from all connected MCP servers.
   * Returns a map of serverName -> instructions.
   */
  getInstructions(): Map<string, string> {
    const result = new Map<string, string>();
    for (const [name, client] of this.clients) {
      if (client.isConnected()) {
        const instructions = client.getInstructions();
        if (instructions) {
          result.set(name, instructions);
        }
      }
    }
    return result;
  }

  /**
   * Get info about all configured MCP servers.
   */
  getServerInfos(): McpServerInfo[] {
    return Array.from(this.clients.values()).map((client) => ({
      name: client.serverName,
      displayName: client.serverName,
      state: client.getState(),
      error: client.getError(),
      tools: this.tools.filter((t) =>
        this.toolToServer.get(t.name) === client.serverName
      ),
    }));
  }

  /**
   * Call an MCP tool by its full name.
   */
  async callTool(
    fullName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const parsed = parseMcpToolName(fullName);
    if (!parsed) {
      throw new Error(`Invalid MCP tool name: ${fullName}`);
    }

    const { serverName, toolName } = parsed;
    const client = this.clients.get(serverName);

    if (!client) {
      throw new Error(`MCP server "${serverName}" not found`);
    }

    if (!client.isConnected()) {
      throw new Error(`MCP server "${serverName}" is not connected`);
    }

    const result = await client.callTool(toolName, args);

    // Format result for LLM consumption
    return formatMcpResult(result);
  }

  /**
   * Connect to all servers in config and collect tools.
   */
  private async connectServers(config: McpConfig): Promise<void> {
    const entries = Object.entries(config.mcpServers);
    this.logger.info(`Connecting to ${entries.length} MCP server(s)`);

    const results = await Promise.allSettled(
      entries.map(async ([name, rawConfig]) => {
        const config = expandServerConfigEnv(rawConfig);
        const client = new MCPClient({ serverName: name, config });

        try {
          await client.connect();
          this.clients.set(name, client);

          // Fetch tools
          const mcpTools = await client.listTools();
          const adaptedTools = mcpTools.map((mcpTool) =>
            this.adaptMcpTool(mcpTool, name)
          );

          for (const tool of adaptedTools) {
            this.tools.push(tool);
            this.toolToServer.set(tool.name, name);
          }

          this.logger.info(
            `Server "${name}" connected with ${adaptedTools.length} tool(s)`
          );
        } catch (error) {
          this.logger.error(
            `Failed to connect to MCP server "${name}":`,
            serializeError(error)
          );
        }
      })
    );

    const successCount = results.filter((r) => r.status === 'fulfilled').length;
    this.logger.info(
      `MCP initialization complete: ${successCount}/${entries.length} server(s) connected, ${this.tools.length} tool(s) available`
    );
  }

  /**
   * Adapt an MCP tool to Life Agent Tool format.
   */
  private adaptMcpTool(
    mcpTool: import('@modelcontextprotocol/sdk/types.js').Tool,
    serverName: string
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
        const result = await this.callTool(fullName, input);
        return {
          content: result as string,
        };
      },
    };
  }
}

/**
 * Build full MCP tool name: mcp__{serverName}__{toolName}
 */
export function buildMcpToolName(
  serverName: string,
  toolName: string
): string {
  return [MCP_TOOL_PREFIX, serverName, toolName].join(MCP_TOOL_SEPARATOR);
}

/**
 * Parse an MCP tool full name.
 * Returns null if not a valid MCP tool name.
 */
export function parseMcpToolName(
  fullName: string
): { serverName: string; toolName: string } | null {
  const parts = fullName.split(MCP_TOOL_SEPARATOR);
  if (parts.length < 3 || parts[0] !== MCP_TOOL_PREFIX) {
    return null;
  }
  const serverName = parts[1];
  const toolName = parts.slice(2).join(MCP_TOOL_SEPARATOR);
  return { serverName, toolName };
}

/**
 * Check if a tool name is an MCP tool.
 */
export function isMcpToolName(name: string): boolean {
  return parseMcpToolName(name) !== null;
}

/**
 * Format MCP tool result for LLM consumption.
 */
function formatMcpResult(
  result: import('@modelcontextprotocol/sdk/types.js').CallToolResult
): string {
  if (!result.content || result.content.length === 0) {
    return '';
  }

  const parts = result.content.map((item) => {
    if (item.type === 'text') {
      return item.text;
    }
    if (item.type === 'image') {
      return `[Image: ${item.mimeType || 'unknown'}]`;
    }
    if (item.type === 'resource') {
      return `[Resource: ${item.resource.uri}]`;
    }
    return JSON.stringify(item);
  });

  return parts.join('\n');
}
