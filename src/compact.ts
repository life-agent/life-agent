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

// Compact Prompt (from Claude Code) - with dynamic token limit
function getCompactPrompt(maxSummaryTokens: number): string {
  return `You are a helpful AI assistant tasked with summarizing conversations.

CRITICAL: Respond with TEXT ONLY. Do NOT call any tools.

Your task is to create a detailed summary of the conversation so far, paying close attention to the user's explicit requests and your previous actions.
This summary should be thorough in capturing technical details, code patterns, and architectural decisions that would be essential for continuing development work without losing context.

IMPORTANT: Your summary MUST be limited to approximately ${maxSummaryTokens} tokens. Be concise while preserving essential technical details.

Before providing your final summary, wrap your analysis in <analysis> tags to organize your thoughts and ensure you've covered all necessary points. In your analysis process:

1. Chronologically analyze each message and section of the conversation. For each section thoroughly identify:
   - The user's explicit requests and intents
   - Your approach to addressing the user's requests
   - Key decisions, technical concepts and code patterns
   - Specific details like:
     - file names
     - full code snippets
     - function signatures
     - file edits
   - Errors that you ran into and how you fixed them
   - Pay special attention to specific user feedback that you received, especially if the user told you to do something differently.
2. Double-check for technical accuracy and completeness, addressing each required element thoroughly.

Your summary should include the following sections:

1. Primary Request and Intent: Capture all of the user's explicit requests and intents in detail
2. Key Technical Concepts: List all important technical concepts, technologies, and frameworks discussed.
3. Files and Code Sections: Enumerate specific files and code sections examined, modified, or created. Pay special attention to the most recent messages and include full code snippets where applicable and include a summary of why this file read or edit is important.
4. Errors and fixes: List all errors that you ran into, and how you fixed them. Pay special attention to specific user feedback that you received, especially if the user told you to do something differently.
5. Problem Solving: Document problems solved and any ongoing troubleshooting efforts.
6. All user messages: List ALL user messages that are not tool results. These are critical for understanding the users' feedback and changing intent.
7. Pending Tasks: Outline any pending tasks that you have explicitly been asked to work on.
8. Current Work: Describe in detail precisely what was being worked on immediately before this summary request, paying special attention to the most recent messages from both user and assistant. Include file names and code snippets where applicable.
9. Optional Next Step: List the next step that you will take that is related to the most recent work you were doing. IMPORTANT: ensure that this step is DIRECTLY in line with the user's most recent explicit requests, and the task you were working on immediately before this summary request. If your last task was concluded, then only list next steps if they are explicitly in line with the users request. Do not start on tangential requests or really old requests that were already completed without confirming with the user first.
                       If there is a next step, include direct quotes from the most recent conversation showing exactly what task you were working on and where you left off. This should be verbatim to ensure there's no drift in task interpretation.

Here's an example of how your output should be structured:

<example>
<analysis>
[Your thought process, ensuring all points are covered thoroughly and accurately]
</analysis>

<summary>
1. Primary Request and Intent:
   [Detailed description]

2. Key Technical Concepts:
   - [Concept 1]
   - [Concept 2]
   - [...]

3. Files and Code Sections:
   - [File Name 1]
      - [Summary of why this file is important]
      - [Summary of the changes made to this file, if any]
      - [Important Code Snippet]
   - [File Name 2]
      - [Important Code Snippet]
   - [...]

4. Errors and fixes:
    - [Detailed description of error 1]:
      - [How you fixed the error]
      - [User feedback on the error if any]
    - [...]

5. Problem Solving:
   [Description of solved problems and ongoing troubleshooting]

6. All user messages:
    - [Detailed non tool use user message]
    - [...]

7. Pending Tasks:
   - [Task 1]
   - [Task 2]
   - [...]

8. Current Work:
   [Precise description of current work]

9. Optional Next Step:
   [Optional Next step to take]

</summary>
</example>

Please provide your summary based on the conversation so far, following this structure and ensuring precision and thoroughness in your response. Keep your summary under approximately ${maxSummaryTokens} tokens.`;
}

export interface CompactResult {
  messages: Message[];
  preCompactCount: number;
  postCompactCount: number;
  boundaryMessage?: CompactBoundaryMessage;
  summaryMessage?: UserMessage;
  /** Messages that were preserved from before compaction (already in storage) */
  preservedMessages?: Message[];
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
        authToken: this.apiKey,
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
   * Calculate the number of messages to keep after compaction.
   * Finds the maximum N such that: boundary + summary + last N messages < threshold / 3
   */
  private calculateMessagesToKeep(
    messages: Message[],
    summaryContent: string
  ): Message[] {
    const targetTokens = Math.floor(this.threshold / 3);
    const preCompactCount = estimateTotalTokens(messages);

    // Create boundary and summary messages for estimation
    const boundaryMessage: CompactBoundaryMessage = {
      role: 'user',
      content: `[Compact Boundary] Type: auto, Pre-compact tokens: ${preCompactCount}`,
      type: 'compact_boundary',
      compactType: 'auto',
      preCompactTokens: preCompactCount,
      timestamp: Date.now(),
    };

    const summaryMessage: UserMessage = {
      role: 'user',
      content: summaryContent,
      timestamp: Date.now(),
    };

    // Base tokens (boundary + summary)
    const baseTokens = estimateTokens(boundaryMessage) + estimateTokens(summaryMessage) + 8; // +8 for message overhead

    // Filter out existing compact boundary messages from candidates
    const candidateMessages = messages.filter(m => !isCompactBoundaryMessage(m));

    // Binary search for optimal N
    let left = 0;
    let right = candidateMessages.length;
    let bestN = 0;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const messagesToTest = candidateMessages.slice(-mid);
      const tokensForMessages = messagesToTest.reduce((sum, m) => sum + estimateTokens(m) + 4, 0);
      const totalTokens = baseTokens + tokensForMessages;

      if (totalTokens < targetTokens) {
        bestN = mid;
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    // Always keep at least 1 message if possible
    if (bestN === 0 && candidateMessages.length > 0) {
      bestN = 1;
    }

    const result = candidateMessages.slice(-bestN);
    this.logger.info(`Calculated messages to keep: ${result.length} (target: <${targetTokens} tokens)`);
    return result;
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
      const summaryContent = `[Session Summary]\n\n${sessionMemory}`;

      // Calculate messages to keep based on target token limit
      const messagesToKeep = this.calculateMessagesToKeep(messages, summaryContent);

      // Create boundary message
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
        content: summaryContent,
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
        preservedMessages: messagesToKeep,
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

      // Calculate max summary tokens as 1/3 of threshold
      const maxSummaryTokens = Math.floor(this.threshold / 3);

      const prompt = getCompactPrompt(maxSummaryTokens) + '\n\nConversation to summarize:\n' + conversation.join('\n\n');

      this.logger.info('Generating LLM summary for compaction...');

      const response = await this.client.messages.create({
        model: this.model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxSummaryTokens,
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
    const summaryContent = `[Context Summary]\n\n${summary}`;

    // Calculate messages to keep based on target token limit
    const messagesToKeep = this.calculateMessagesToKeep(messages, summaryContent);

    // Create boundary message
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
      content: summaryContent,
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
      preservedMessages: messagesToKeep,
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
