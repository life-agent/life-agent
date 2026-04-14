/**
 * Compact Manager - Automatic context compaction
 *
 * When token count exceeds threshold, summarize older messages
 * to reduce context window size while preserving meaning.
 */

import type { Message, Logger } from './types.js';

export interface CompactResult {
  messages: Message[];
  preCompactCount: number;
  postCompactCount: number;
}

export interface CompactManagerOptions {
  contextWindow?: number;
  compactThresholdPct?: number;
  logger?: Logger;
}

/**
 * Estimate tokens in a message
 * Rough approximation: 1 token ≈ 4 characters for English, 1 token ≈ 1 char for CJK
 */
export function estimateTokens(message: Message): number {
  const content = message.content;
  let text = '';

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

  // Estimate: average of 3.5 chars per token (accounts for mixed content)
  return Math.ceil(text.length / 3.5);
}

/**
 * Estimate total tokens in message history
 */
export function estimateTotalTokens(messages: Message[]): number {
  // Base tokens for system prompt + message overhead
  let total = 200;
  for (const msg of messages) {
    total += estimateTokens(msg);
    // Message overhead
    total += 4;
  }
  return total;
}

export class CompactManager {
  private contextWindow: number;
  private compactThresholdPct: number;
  private threshold: number;
  private logger?: Logger;

  constructor(options: CompactManagerOptions) {
    this.contextWindow = options.contextWindow ?? 128000;
    this.compactThresholdPct = options.compactThresholdPct ?? 70;
    this.threshold = Math.floor(this.contextWindow * (this.compactThresholdPct / 100));
    this.logger = options.logger;

    this.logger?.info(`CompactManager initialized: threshold=${this.threshold} tokens (${this.compactThresholdPct}% of ${this.contextWindow})`);
  }

  /**
   * Check if compaction is needed
   */
  shouldCompact(messages: Message[]): boolean {
    const tokenCount = estimateTotalTokens(messages);
    this.logger?.debug(`Token count: ${tokenCount}, threshold: ${this.threshold}, shouldCompact: ${tokenCount > this.threshold}`);
    return tokenCount > this.threshold;
  }

  /**
   * Compact messages if needed
   * Returns null if no compaction needed
   */
  async compactIfNeeded(messages: Message[]): Promise<CompactResult | null> {
    if (!this.shouldCompact(messages)) {
      return null;
    }

    const preCompactCount = estimateTotalTokens(messages);
    this.logger?.info(`Compacting context: ${messages.length} messages, ~${preCompactCount} tokens`);

    // Keep first user message (usually the task description)
    const firstUserMsg = messages.find(m => m.role === 'user');
    const lastMessages = messages.slice(-10); // Keep last 10 messages

    // Create summary of middle messages
    const middleMessages = messages.slice(
      firstUserMsg ? messages.indexOf(firstUserMsg) + 1 : 0,
      -10
    );

    const summary: Message = {
      role: 'user',
      content: this.generateSummary(middleMessages),
    };

    // Build new message list
    const newMessages: Message[] = [];
    if (firstUserMsg) {
      newMessages.push(firstUserMsg);
    }
    if (middleMessages.length > 0) {
      newMessages.push(summary);
    }
    newMessages.push(...lastMessages);

    const postCompactCount = estimateTotalTokens(newMessages);
    this.logger?.info(`Compaction complete: ${preCompactCount} -> ${postCompactCount} tokens, ${messages.length} -> ${newMessages.length} messages`);

    return {
      messages: newMessages,
      preCompactCount,
      postCompactCount,
    };
  }

  /**
   * Generate a summary of messages
   * This is a simple text-based summary; in production you'd use LLM
   */
  private generateSummary(messages: Message[]): string {
    const toolUses: string[] = [];
    const topics: string[] = [];

    for (const msg of messages) {
      if (msg.role === 'assistant') {
        const content = msg.content;
        if (typeof content === 'string') {
          // Extract first sentence as topic
          const firstSentence = content.split(/[.!?]/)[0].slice(0, 50);
          if (firstSentence.length > 10) {
            topics.push(firstSentence);
          }
        } else if (Array.isArray(content)) {
          for (const block of content) {
            if (block.type === 'tool_use') {
              toolUses.push(block.name);
            }
          }
        }
      }
    }

    let summary = '[Summary of previous conversation]\n\n';

    if (topics.length > 0) {
      summary += 'Topics discussed:\n';
      for (const topic of topics.slice(0, 5)) {
        summary += `- ${topic}\n`;
      }
      summary += '\n';
    }

    if (toolUses.length > 0) {
      const uniqueTools = [...new Set(toolUses)];
      summary += `Tools used: ${uniqueTools.join(', ')}\n\n`;
    }

    summary += `[${messages.length} messages summarized]`;

    return summary;
  }

  /**
   * Get current threshold
   */
  getThreshold(): number {
    return this.threshold;
  }
}
