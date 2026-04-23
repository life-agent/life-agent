/**
 * MCP Client - Wraps @modelcontextprotocol/sdk Client for a single server
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import {
  CallToolResultSchema,
  ListToolsResultSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import type {
  McpConnectionState,
  McpServerConfig,
  McpSseConfig,
  McpStdioConfig,
} from './types.js';
import { createLogger, serializeError } from '../utils/logger.js';

export interface MCPClientOptions {
  serverName: string;
  config: McpServerConfig;
}

export class MCPClient {
  serverName: string;
  private config: McpServerConfig;
  private client: Client | null = null;
  private transport: Transport | null = null;
  private state: McpConnectionState = 'disconnected';
  private errorMessage?: string;
  private logger: ReturnType<typeof createLogger>;

  constructor(options: MCPClientOptions) {
    this.serverName = options.serverName;
    this.config = options.config;
    this.logger = createLogger(`MCP:${this.serverName}`);
  }

  getState(): McpConnectionState {
    return this.state;
  }

  getError(): string | undefined {
    return this.errorMessage;
  }

  isConnected(): boolean {
    return this.state === 'connected' && this.client !== null;
  }

  /**
   * Connect to the MCP server.
   */
  async connect(): Promise<void> {
    if (this.isConnected()) {
      this.logger.info('Already connected');
      return;
    }

    this.state = 'connecting';
    this.errorMessage = undefined;

    try {
      // Create transport based on config type
      this.transport = this.createTransport();

      // Create client
      this.client = new Client(
        {
          name: 'life-agent',
          version: '0.1.0',
        },
        {
          capabilities: {},
        }
      );

      // Connect
      await this.client.connect(this.transport);
      this.state = 'connected';
      this.logger.info('Connected to MCP server');
    } catch (error) {
      this.state = 'error';
      this.errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.error('Failed to connect:', serializeError(error));
      throw error;
    }
  }

  /**
   * Disconnect from the MCP server.
   */
  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close();
        this.logger.info('Disconnected from MCP server');
      } catch (error) {
        this.logger.warn('Error during disconnect:', serializeError(error));
      }
      this.client = null;
    }

    if (this.transport) {
      try {
        await this.transport.close();
      } catch (error) {
        this.logger.warn('Error closing transport:', serializeError(error));
      }
      this.transport = null;
    }

    this.state = 'disconnected';
  }

  /**
   * Get server instructions from the MCP server.
   */
  getInstructions(): string | undefined {
    if (!this.client || !this.isConnected()) {
      return undefined;
    }
    return this.client.getInstructions();
  }

  /**
   * List available tools from the MCP server.
   */
  async listTools(): Promise<Tool[]> {
    if (!this.client || !this.isConnected()) {
      throw new Error(`MCP client "${this.serverName}" is not connected`);
    }

    try {
      const result = await this.client.request(
        { method: 'tools/list', params: {} },
        ListToolsResultSchema
      );
      return result.tools || [];
    } catch (error) {
      this.logger.error('Failed to list tools:', serializeError(error));
      throw error;
    }
  }

  /**
   * Call a tool on the MCP server.
   */
  async callTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<CallToolResult> {
    if (!this.client || !this.isConnected()) {
      throw new Error(`MCP client "${this.serverName}" is not connected`);
    }

    this.logger.info(`Calling tool "${toolName}"`);

    try {
      const result = await this.client.request(
        {
          method: 'tools/call',
          params: {
            name: toolName,
            arguments: args,
          },
        },
        CallToolResultSchema
      );

      return result;
    } catch (error) {
      this.logger.error(
        `Tool "${toolName}" call failed:`,
        serializeError(error)
      );
      throw error;
    }
  }

  /**
   * Create transport based on config type.
   */
  private createTransport(): Transport {
    const config = this.config;

    if (config.type === 'sse') {
      const sseConfig = config as McpSseConfig;
      return new SSEClientTransport(new URL(sseConfig.url));
    }

    if (config.type === 'http') {
      // HTTP transport not yet supported by SDK 1.x in the same way
      // Fall through to stdio as default
      this.logger.warn(
        'HTTP transport not fully supported yet, falling back to stdio'
      );
    }

    // Default: stdio
    const stdioConfig = config as McpStdioConfig;
    return new StdioClientTransport({
      command: stdioConfig.command,
      args: stdioConfig.args || [],
      env: stdioConfig.env,
      cwd: stdioConfig.cwd,
    });
  }
}
