/**
 * MCP (Model Context Protocol) Support
 *
 * Exports all MCP-related types and classes.
 */

export { MCPClient } from './client.js';
export {
  expandEnvVars,
  expandServerConfigEnv,
  getDefaultMcpConfigPath,
  loadMcpConfig,
} from './config.js';
export {
  buildMcpToolName,
  isMcpToolName,
  MCPClientManager,
  parseMcpToolName,
} from './manager.js';
export type { MCPClientManagerOptions } from './manager.js';
export { createMcpTool } from './tool-adapter.js';
export type {
  McpConfig,
  McpConnectionState,
  McpHttpConfig,
  McpServerConfig,
  McpServerInfo,
  McpSseConfig,
  McpStdioConfig,
  McpToolName,
  McpTransportType,
} from './types.js';
