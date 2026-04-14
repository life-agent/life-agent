/**
 * Tool base class and factory
 * Reference: Claude Code src/Tool.ts, shenbi-agent-sdk tools.py
 */

import type { Tool, ToolInputJSONSchema, ToolResult, ToolContext } from '../types.js';

export type ToolExecuteFn = (
  input: Record<string, unknown>,
  context: ToolContext
) => Promise<ToolResult>;

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: ToolInputJSONSchema;
  execute: ToolExecuteFn;
}

/**
 * Build a tool from definition
 */
export function buildTool(definition: ToolDefinition): Tool {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    execute: definition.execute,
  };
}

/**
 * Create a text result
 */
export function textResult(text: string): ToolResult {
  return { content: text };
}

/**
 * Create an error result
 */
export function errorResult(error: string): ToolResult {
  return { content: { error }, isError: true };
}

/**
 * Create a JSON result
 */
export function jsonResult(data: Record<string, unknown>): ToolResult {
  return { content: data };
}
