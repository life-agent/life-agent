/**
 * MCP Configuration Loader
 *
 * Reads ~/.life/mcp.json and validates the configuration.
 */

import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import type { McpConfig, McpServerConfig } from './types.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('MCP:Config');

/**
 * Default MCP config path: ~/.life/mcp.json
 */
export function getDefaultMcpConfigPath(rootDir: string): string {
  return join(rootDir, 'mcp.json');
}

/**
 * Load MCP configuration from file.
 * Returns null if file doesn't exist or is invalid.
 */
export function loadMcpConfig(configPath: string): McpConfig | null {
  if (!existsSync(configPath)) {
    logger.debug(`MCP config not found at ${configPath}`);
    return null;
  }

  try {
    const content = readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(content) as McpConfig;

    if (!parsed.mcpServers || typeof parsed.mcpServers !== 'object') {
      logger.warn(`Invalid MCP config: missing 'mcpServers' field`);
      return null;
    }

    // Validate each server config
    const validServers: Record<string, McpServerConfig> = {};
    for (const [name, config] of Object.entries(parsed.mcpServers)) {
      if (validateServerConfig(name, config)) {
        validServers[name] = config as McpServerConfig;
      }
    }

    if (Object.keys(validServers).length === 0) {
      logger.warn('No valid MCP servers found in config');
      return null;
    }

    logger.info(
      `Loaded MCP config with ${Object.keys(validServers).length} server(s)`
    );
    return { mcpServers: validServers };
  } catch (error) {
    logger.error('Failed to load MCP config:', error);
    return null;
  }
}

/**
 * Validate a single server configuration.
 */
function validateServerConfig(
  name: string,
  config: unknown
): config is McpServerConfig {
  if (!config || typeof config !== 'object') {
    logger.warn(`Invalid MCP server config for "${name}": not an object`);
    return false;
  }

  const cfg = config as Record<string, unknown>;

  // Determine transport type
  const type = (cfg.type as string) || 'stdio';

  if (type === 'stdio') {
    if (!cfg.command || typeof cfg.command !== 'string') {
      logger.warn(
        `Invalid MCP server "${name}": stdio transport requires 'command'`
      );
      return false;
    }
  } else if (type === 'sse' || type === 'http') {
    if (!cfg.url || typeof cfg.url !== 'string') {
      logger.warn(
        `Invalid MCP server "${name}": ${type} transport requires 'url'`
      );
      return false;
    }
  } else {
    logger.warn(
      `Invalid MCP server "${name}": unsupported transport type "${type}"`
    );
    return false;
  }

  return true;
}

/**
 * Expand environment variables in a string.
 * Supports ${VAR} syntax.
 */
export function expandEnvVars(value: string): string {
  return value.replace(/\$\{([^}]+)\}/g, (_match, varName) => {
    return process.env[varName] || '';
  });
}

/**
 * Expand environment variables in server config.
 */
export function expandServerConfigEnv(config: McpServerConfig): McpServerConfig {
  const expanded = { ...config };

  if ('command' in expanded && expanded.command) {
    expanded.command = expandEnvVars(expanded.command);
  }

  if ('args' in expanded && expanded.args) {
    expanded.args = expanded.args.map((arg) => expandEnvVars(arg));
  }

  if ('url' in expanded && expanded.url) {
    expanded.url = expandEnvVars(expanded.url);
  }

  if ('headers' in expanded && expanded.headers) {
    expanded.headers = Object.fromEntries(
      Object.entries(expanded.headers).map(([k, v]) => [
        k,
        expandEnvVars(v),
      ])
    );
  }

  if ('env' in expanded && expanded.env) {
    expanded.env = Object.fromEntries(
      Object.entries(expanded.env).map(([k, v]) => [k, expandEnvVars(v)])
    );
  }

  return expanded;
}
