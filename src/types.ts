/**
 * Life Agent - Type Definitions
 */

// ============================================================================
// Message Types (Aligned with Anthropic API)
// ============================================================================

export interface TextBlock {
  type: 'text';
  text: string;
}

export interface ToolUseBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string | Record<string, unknown>;
  is_error?: boolean;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

export interface UserMessage {
  role: 'user';
  content: string | ContentBlock[];
  timestamp?: number;
}

export interface AssistantMessage {
  role: 'assistant';
  content: string | ContentBlock[];
  timestamp?: number;
}

export interface CompactBoundaryMessage {
  role: 'user';
  content: string;
  type: 'compact_boundary';
  compactType: 'auto' | 'manual';
  preCompactTokens: number;
  timestamp?: number;
}

export type Message = UserMessage | AssistantMessage | CompactBoundaryMessage;

// ============================================================================
// SSE Event Types (for streaming to WebUI)
// ============================================================================

export interface MessageStartEvent {
  type: 'message_start';
  message: { id: string; role: string };
}

export interface ContentBlockDeltaEvent {
  type: 'content_block_delta';
  delta: TextBlock;
}

export interface ContentBlockStartEvent {
  type: 'content_block_start';
  content_block: ToolUseBlock;
}

export interface ToolResultEvent {
  type: 'tool_result';
  tool_use_id: string;
  content: Record<string, unknown>;
  duration?: number;
}

export interface MessageStopEvent {
  type: 'message_stop';
}

export interface CompactCompleteEvent {
  type: 'compact_complete';
  preTokens: number;
  postTokens: number;
}

export interface ErrorEvent {
  type: 'error';
  error: string;
}

export type SSEEvent =
  | MessageStartEvent
  | ContentBlockDeltaEvent
  | ContentBlockStartEvent
  | ToolResultEvent
  | MessageStopEvent
  | CompactCompleteEvent
  | ErrorEvent;

// ============================================================================
// Tool Types
// ============================================================================

export interface ToolInputJSONSchema {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  [key: string]: unknown;
}

export interface ToolContext {
  /** Session ID */
  sessionId: string;
  /** Tool use ID from LLM */
  toolUseId: string;
  /** Agent data directory */
  agentDataDir: string;
  /** Callback to stream events to client */
  streamEvent: (event: SSEEvent) => Promise<void>;
  /** File registry for generated files */
  fileRegistry: Map<string, string>;
}

export interface ToolResult {
  /** Result content */
  content: Record<string, unknown> | string;
  /** Whether this is an error result */
  isError?: boolean;
}

export interface Tool {
  /** Tool name (unique identifier) */
  name: string;
  /** Tool description for LLM */
  description: string;
  /** JSON Schema for input validation */
  parameters: ToolInputJSONSchema;
  /** Execute the tool */
  execute: (input: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>;
}

// ============================================================================
// Session Types
// ============================================================================

export interface Session {
  /** Session ID */
  id: string;
  /** Agent ID */
  agentId: string;
  /** Creation timestamp */
  createdAt: number;
  /** Last update timestamp */
  updatedAt: number;
  /** Message history */
  messages: Message[];
  /** Session metadata */
  metadata: SessionMetadata;
}

export interface SessionMetadata {
  /** Optional title */
  title?: string;
  /** Message count */
  messageCount: number;
  /** File registry: file_id -> file_path */
  fileRegistry: Record<string, string>;
}

// ============================================================================
// Agent Configuration
// ============================================================================

export interface AgentConfig {
  /** Unique agent identifier */
  agentId: string;
  /** Display name (defaults to agentId) */
  name?: string;
  /** Anthropic API key */
  apiKey: string;
  /** Custom API base URL */
  baseUrl?: string;
  /** Model name (default: claude-sonnet-4-6) */
  model?: string;
  /** HTTP server port (default: 8000) */
  port?: number;
  /** HTTP server host (default: 0.0.0.0) */
  host?: string;
  /** Root directory for agent data (default: ~/.life) */
  rootDir?: string;
  /** Custom tools */
  tools?: Tool[];
  /** Auto-start HTTP server (default: true) */
  autoStart?: boolean;
  /** Enable WebUI (default: true) */
  enableWebUI?: boolean;
  /** Custom system prompt */
  systemPrompt?: string;
  /** Max turns per query (default: 50) */
  maxTurns?: number;
  /** Enable automatic memory injection (default: true) */
  enableAutoMemory?: boolean;
  /** Enable automatic context compaction (default: true) */
  enableAutoCompact?: boolean;
  /** Context window size in tokens (default: 128000) */
  contextWindow?: number;
  /** Compaction threshold percentage (default: 70) */
  compactThresholdPct?: number;
  /** Max tokens per LLM response (default: 8192) */
  maxTokens?: number;
  /** Server base path for API routes (default: '') */
  basePath?: string;
  /**
   * Initial identity for the agent - core identity, personality, and soul.
   * Free-form Markdown text that defines who the agent is.
   * Written to ~/.life/agents/{agentId}/identity.md at initialization (only if file doesn't exist).
   * Agent can modify this file at runtime using file tools (should be infrequent).
   */
  initialIdentity?: string;
}

// ============================================================================
// Query Engine Configuration
// ============================================================================

import type { SessionStorage } from './session-storage.js';

export interface QueryEngineConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
  tools: Tool[];
  systemPrompt?: string;
  maxTurns: number;
  logger?: Logger;
  enableAutoMemory?: boolean;
  enableAutoCompact?: boolean;
  contextWindow?: number;
  compactThresholdPct?: number;
  rootDir?: string;
  sessionStorage?: SessionStorage;
  maxTokens?: number;
  agentId: string;
  agentName?: string;
}

// ============================================================================
// Logger Interface
// ============================================================================

export interface Logger {
  debug: (msg: string, ...args: unknown[]) => void;
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
}
