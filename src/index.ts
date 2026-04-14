/**
 * Life Agent SDK - Main entry point
 */

// Export main classes
export { Agent } from './agent.js';
export { Session } from './session.js';
export { QueryEngine } from './query-engine.js';

// Export memory
export { MemoryManager } from './memory.js';
export { MemoryExtractor } from './memory-extractor.js';
export { CompactManager, estimateTokens, estimateTotalTokens } from './compact.js';

// Export tools
export { buildTool, getDefaultTools } from './tools/index.js';
export type { Tool, ToolResult, ToolContext } from './types.js';

// Export types
export type {
  AgentConfig,
  Session as SessionType,
  Message,
  SSEEvent,
  ContentBlock,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
} from './types.js';
