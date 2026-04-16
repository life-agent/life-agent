/**
 * Compact Manager - Automatic context compaction
 *
 * When token count exceeds threshold, summarize older messages
 * to reduce context window size while preserving meaning.
 */

import type { Message, Logger, CompactBoundaryMessage, UserMessage } from './types.js';
import { SessionMemoryManager } from './session-memory.js';
import { createLogger, serializeError } from './utils/logger.js';
import Anthropic from '@anthropic-ai/sdk';

// Constants
const DEFAULT_COMPACT_THRESHOLD_PCT = 70;
const MAX_CONSECUTIVE_FAILURES = 3;
const MAX_OUTPUT_TOKENS_FOR_SUMMARY = 4096;

// Compact Prompt (9 sections)
const COMPACT_PROMPT_TEMPLATE = `You are a helpful AI assistant tasked with summarizing conversations.

CRITICAL: Respond with TEXT ONLY. Do NOT call any tools.

Your task is to create a detailed summary of the conversation so far, paying close attention to the user's explicit requests and your previous actions.

Before providing your final summary, wrap your analysis in <analysis> tags to organize your thoughts. Then provide the final summary in <summary> tags.

Your summary should include the following sections:

1. **Primary Request and Intent**: Capture all of the user's explicit requests and intents in detail
2. **Key Technical Concepts**: List all important technical concepts, technologies, and frameworks discussed
3. **Files and Code Sections**: Enumerate specific files and code sections examined, modified, or created. Include full code snippets where applicable
4. **Errors and fixes**: List all errors that you ran into, and how you fixed them
5. **Problem Solving**: Document problems solved and any ongoing troubleshooting efforts
6. **All user messages**: List ALL user messages that are not tool results
7. **Pending Tasks**: Outline any pending tasks that you have explicitly been asked to work on
8. **Current Work**: Describe precisely what was being worked on immediately before this summary request
9. **Optional Next Step**: List the next step that you will take

Output format:
<analysis>
Your thought process ensuring all points are covered
</analysis>

<summary>
1. Primary Request and Intent:
   [Detailed description]

2. Key Technical Concepts:
   - [Concept 1]
   - [Concept 2]

3. Files and Code Sections:
   - [File Name]
     [Code snippet]

4. Errors and fixes:
   - [Error]: [How fixed]

5. Problem Solving:
   [Description]

6. All user messages:
   - [Message]

7. Pending Tasks:
   - [Task]

8. Current Work:
   [Description]

9. Optional Next Step:
   [Next step]
</summary>`;

export interface CompactResult {
  messages: Message[];
  preCompactCount: number;
  postCompactCount: number;
  boundaryMessage?: CompactBoundaryMessage;
  summaryMessage?: UserMessage;
}

export interface CompactManagerOptions {
  contextWindow?: number;
  compactThresholdPct?: number;
  logger?: Logger;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  sessionMemoryManager?: SessionMemoryManager;
}

export interface AutoCompactState {
  consecutiveFailures: number;
  lastCompactTime?: number;
}

/**
 * Estimate tokens in a message
 * Rough approximation: 1 token ≈ 4 characters
 */
export function estimateTokens(message: Message): number {
  // Skip compact boundary messages
  if (isCompactBoundaryMessage(message)) {
    return 50; // Small overhead for boundary markers
  }

  let text = '';
  const content = message.content;

  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (block.type === 'text') {
        text += block.text;
      } else if (block.type === 'tool_use') {
        text += JSON.stringify(block.input);
      } else if (block.type === 'tool_result') {
        text += typeof block.content === 'string' ? block.content : JSON.stringify(block.content);
      }
    }
  }

  return Math.ceil(text.length / 4);
}

/**
 * Estimate total tokens in message history
 */
export function estimateTotalTokens(messages: Message[]): number {
  // Base tokens for system prompt overhead
  let total = 200;
  for (const msg of messages) {
    total += estimateTokens(msg);
    total += 4; // Message overhead
  }
  return total;
}

/**
 * Format compact summary by stripping analysis block
 */
function formatCompactSummary(summary: string): string {
  // Strip analysis section
  let formatted = summary.replace(/<analysis>[\s\S]*?<\/analysis>/gi, '');

  // Extract summary section
  const summaryMatch = formatted.match(/<summary>([\s\S]*?)<\/summary>/i);
  if (summaryMatch) {
    formatted = summaryMatch[1].trim();
  }

  // Clean up extra whitespace
  formatted = formatted.replace(/\n{3,}/g, '\n\n');

  return formatted;
}

/**
 * Check if message is a compact boundary
 */
export function isCompactBoundaryMessage(message: Message): boolean {
  return message.role === 'user' &&
    'type' in message &&
    message.type === 'compact_boundary';
}

export class CompactManager {
  private contextWindow: number;
  private compactThresholdPct: number;
  private threshold: number;
  private logger: Logger;
  private apiKey?: string;
  private model: string;
  private baseUrl?: string;
  private sessionMemoryManager?: SessionMemoryManager;
  private autoCompactState: AutoCompactState = { consecutiveFailures: 0 };
  private client?: Anthropic;

  constructor(options: CompactManagerOptions) {
    this.contextWindow = options.contextWindow ?? 128000;
    this.compactThresholdPct = options.compactThresholdPct ?? DEFAULT_COMPACT_THRESHOLD_PCT;
    this.threshold = Math.floor(this.contextWindow * (this.compactThresholdPct / 100));
    this.logger = options.logger ?? createLogger('CompactManager');
    this.apiKey = options.apiKey;
    this.model = options.model || 'claude-sonnet-4-6';
    this.baseUrl = options.baseUrl;
    this.sessionMemoryManager = options.sessionMemoryManager;

    if (this.apiKey) {
      this.client = new Anthropic({
        apiKey: this.apiKey,
        baseURL: this.baseUrl,
      });
    }

    this.logger.info(`CompactManager initialized: threshold=${this.threshold} tokens (${this.compactThresholdPct}% of ${this.contextWindow})`);
  }

  /**
   * Check if compaction is needed
   */
  shouldCompact(messages: Message[]): boolean {
    // Check circuit breaker
    if (this.autoCompactState.consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
      this.logger.warn(`Auto-compact circuit breaker active: ${this.autoCompactState.consecutiveFailures} consecutive failures`);
      return false;
    }

    const tokenCount = estimateTotalTokens(messages);
    this.logger.debug(`Token count: ${tokenCount}, threshold: ${this.threshold}, shouldCompact: ${tokenCount > this.threshold}`);
    return tokenCount > this.threshold;
  }

  /**
   * Try Session Memory compaction (Strategy 1)
   */
  private async trySessionMemoryCompact(
    messages: Message[],
    sessionId: string
  ): Promise<CompactResult | null> {
    if (!this.sessionMemoryManager) {
      return null;
    }

    try {
      // Check if session memory exists and is not empty
      const isEmpty = await this.sessionMemoryManager.isSessionMemoryEmpty(sessionId);
      if (isEmpty) {
        this.logger.debug('Session memory is empty, falling back to LLM summary');
        return null;
      }

      const sessionMemory = await this.sessionMemoryManager.getSessionMemory(sessionId);
      if (!sessionMemory) {
        return null;
      }

      const preCompactCount = estimateTotalTokens(messages);

      // Keep last 10 messages (excluding compact boundary messages)
      const messagesToKeep = messages.slice(-10).filter(m => !isCompactBoundaryMessage(m));

      // Create boundary message (as user message since Anthropic API doesn't allow system in messages array)
      const boundaryMessage: CompactBoundaryMessage = {
        role: 'user',
        content: `[Compact Boundary] Type: auto, Pre-compact tokens: ${preCompactCount}`,
        type: 'compact_boundary',
        compactType: 'auto',
        preCompactTokens: preCompactCount,
        timestamp: Date.now(),
      };

      // Create summary message from session memory
      const summaryMessage: UserMessage = {
        role: 'user',
        content: `[Session Summary]\n\n${sessionMemory}`,
        timestamp: Date.now(),
      };

      // Build new message list
      const newMessages: Message[] = [
        boundaryMessage,
        summaryMessage,
        ...messagesToKeep,
      ];

      const postCompactCount = estimateTotalTokens(newMessages);

      this.logger.info(`Session Memory compact complete: ${preCompactCount} -> ${postCompactCount} tokens`);

      return {
        messages: newMessages,
        preCompactCount,
        postCompactCount,
        boundaryMessage,
        summaryMessage,
      };
    } catch (error) {
      this.logger.warn('Session memory compact failed:', error);
      return null;
    }
  }

  /**
   * Generate LLM summary (Strategy 2)
   */
  private async generateLlmSummary(messages: Message[]): Promise<string | null> {
    if (!this.client) {
      this.logger.error('No API key configured for LLM summary');
      return null;
    }

    try {
      // Build conversation history (limit to last 50 messages to avoid PTL)
      const recentMessages = messages.slice(-50);
      const conversation: string[] = [];

      for (const msg of recentMessages) {
        const role = msg.role;
        let content: string;

        // Skip compact boundary messages
        if (isCompactBoundaryMessage(msg)) {
          continue;
        }

        if (typeof msg.content === 'string') {
          content = msg.content;
        } else if (Array.isArray(msg.content)) {
          const texts: string[] = [];
          for (const block of msg.content) {
            if (block.type === 'text') {
              texts.push(block.text);
            } else if (block.type === 'tool_use') {
              texts.push(`[Tool: ${block.name}]`);
            } else if (block.type === 'tool_result') {
              const resultText = typeof block.content === 'string'
                ? block.content
                : JSON.stringify(block.content).slice(0, 500);
              texts.push(`[Tool Result: ${resultText}]`);
            }
          }
          content = texts.join('\n');
        } else {
          content = JSON.stringify(msg.content);
        }

        conversation.push(`${role.toUpperCase()}: ${content.slice(0, 2000)}`);
      }

      const prompt = COMPACT_PROMPT_TEMPLATE + '\n\nConversation to summarize:\n' + conversation.join('\n\n');

      this.logger.info('Generating LLM summary for compaction...');

      const response = await this.client.messages.create({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: MAX_OUTPUT_TOKENS_FOR_SUMMARY,
      });

      // Extract text content
      let summary = '';
      for (const block of response.content) {
        if (block.type === 'text') {
          summary = block.text;
          break;
        }
      }

      if (!summary) {
        this.logger.warn('Empty LLM response for summary');
        return null;
      }

      // Format summary
      const formattedSummary = formatCompactSummary(summary);
      this.logger.info('LLM summary generated successfully');

      return formattedSummary;
    } catch (error) {
      this.logger.error('Failed to generate LLM summary:', serializeError(error));
      return null;
    }
  }

  /**
   * Compact using LLM (Strategy 2)
   */
  private async llmCompact(messages: Message[]): Promise<CompactResult | null> {
    const summary = await this.generateLlmSummary(messages);
    if (!summary) {
      return null;
    }

    const preCompactCount = estimateTotalTokens(messages);

    // Keep last 10 messages (excluding compact boundary messages)
    const messagesToKeep = messages.slice(-10).filter(m => !isCompactBoundaryMessage(m));

    // Create boundary message (as user message since Anthropic API doesn't allow system in messages array)
    const boundaryMessage: CompactBoundaryMessage = {
      role: 'user',
      content: `[Compact Boundary] Type: auto, Pre-compact tokens: ${preCompactCount}`,
      type: 'compact_boundary',
      compactType: 'auto',
      preCompactTokens: preCompactCount,
      timestamp: Date.now(),
    };

    // Create summary message
    const summaryMessage: UserMessage = {
      role: 'user',
      content: `[Context Summary]\n\n${summary}`,
      timestamp: Date.now(),
    };

    // Build new message list
    const newMessages: Message[] = [
      boundaryMessage,
      summaryMessage,
      ...messagesToKeep,
    ];

    const postCompactCount = estimateTotalTokens(newMessages);

    this.logger.info(`LLM compact complete: ${preCompactCount} -> ${postCompactCount} tokens`);

    return {
      messages: newMessages,
      preCompactCount,
      postCompactCount,
      boundaryMessage,
      summaryMessage,
    };
  }

  /**
   * Compact messages if needed
   * Dual strategy: 1) Session Memory, 2) LLM Summary
   */
  async compactIfNeeded(messages: Message[], sessionId?: string): Promise<CompactResult | null> {
    if (!this.shouldCompact(messages)) {
      return null;
    }

    const preCompactCount = estimateTotalTokens(messages);
    this.logger.info(`Compacting context: ${messages.length} messages, ~${preCompactCount} tokens`);

    try {
      let result: CompactResult | null = null;

      // Strategy 1: Try Session Memory first
      if (sessionId && this.sessionMemoryManager) {
        this.logger.info('Trying Session Memory compaction...');
        result = await this.trySessionMemoryCompact(messages, sessionId);
        if (result) {
          this.logger.info('Session Memory compaction succeeded');
        } else {
          this.logger.info('Session Memory compaction not available, falling back to LLM');
        }
      }

      // Strategy 2: Fall back to LLM summary
      if (!result && this.client) {
        this.logger.info('Using LLM for compaction...');
        result = await this.llmCompact(messages);
      }

      if (!result) {
        throw new Error('No compaction strategy succeeded');
      }

      // Reset failure count on success
      this.autoCompactState.consecutiveFailures = 0;
      this.autoCompactState.lastCompactTime = Date.now();

      return result;
    } catch (error) {
      // Increment failure count for circuit breaker
      this.autoCompactState.consecutiveFailures++;
      this.logger.error(`Compaction failed (${this.autoCompactState.consecutiveFailures}/${MAX_CONSECUTIVE_FAILURES}):`, serializeError(error));
      throw error;
    }
  }

  /**
   * Get current threshold
   */
  getThreshold(): number {
    return this.threshold;
  }

  /**
   * Get auto-compact state
   */
  getAutoCompactState(): AutoCompactState {
    return { ...this.autoCompactState };
  }

  /**
   * Reset circuit breaker
   */
  resetCircuitBreaker(): void {
    this.autoCompactState.consecutiveFailures = 0;
    this.logger.info('Auto-compact circuit breaker reset');
  }
}
