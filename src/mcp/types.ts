/**
 * MCP (Model Context Protocol) Type Definitions
 */

import type { Tool } from '../types.js';

// ============================================================================
// Configuration Types
// ============================================================================

/** MCP Server transport type */
export type McpTransportType = 'stdio' | 'sse' | 'http';

/** Base MCP server configuration */
export interface McpServerConfigBase {
  /** Server display name (user-defined) */
  name?: string;
}

/** stdio transport configuration */
export interface McpStdioConfig extends McpServerConfigBase {
  type?: 'stdio';
  /** Command to execute */
  command: string;
  /** Command arguments */
  args?: string[];
  /** Environment variables */
  env?: Record<string, string>;
  /** Working directory */
  cwd?: string;
}

/** SSE transport configuration */
export interface McpSseConfig extends McpServerConfigBase {
  type: 'sse';
  /** SSE endpoint URL */
  url: string;
  /** HTTP headers */
  headers?: Record<string, string>;
}

/** HTTP transport configuration */
export interface McpHttpConfig extends McpServerConfigBase {
  type: 'http';
  /** HTTP endpoint URL */
  url: string;
  /** HTTP headers */
  headers?: Record<string, string>;
}

/** Union of all MCP server configurations */
export type McpServerConfig = McpStdioConfig | McpSseConfig | McpHttpConfig;

/** Root MCP configuration file (~/.life/mcp.json) */
export interface McpConfig {
  mcpServers: Record<string, McpServerConfig>;
}

// ============================================================================
// Runtime Types
// ============================================================================

/** Connection state of an MCP client */
export type McpConnectionState =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

/** Runtime info for a connected MCP server */
export interface McpServerInfo {
  /** Server name (from config key) */
  name: string;
  /** Display name */
  displayName: string;
  /** Current connection state */
  state: McpConnectionState;
  /** Error message if state is 'error' */
  error?: string;
  /** Available tools */
  tools: Tool[];
}

/** Parsed MCP tool name */
export interface McpToolName {
  /** Server name */
  serverName: string;
  /** Original tool name from MCP server */
  toolName: string;
}

// ============================================================================
// Constants
// ============================================================================

/** Prefix for MCP tool names: mcp__{server}__{tool} */
export const MCP_TOOL_PREFIX = 'mcp';

/** Separator for MCP tool name parts */
export const MCP_TOOL_SEPARATOR = '__';

/** Default timeout for MCP tool calls (10 minutes) */
export const DEFAULT_MCP_TOOL_TIMEOUT_MS = 10 * 60 * 1000;

/** Default timeout for MCP server connection (30 seconds) */
export const DEFAULT_MCP_CONNECT_TIMEOUT_MS = 30 * 1000;
