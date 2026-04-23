/**
 * Memory Extractor - Auto-extract memories from conversation (Claude Code style)
 *
 * Analyzes conversation after each turn and extracts information worth remembering.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { Message, Logger } from './types.js';
import { MemoryManager } from './memory.js';
import { createLogger } from './utils/logger.js';

// Prompt for memory extraction (based on Claude Code's extractMemories prompt)
const EXTRACTION_PROMPT = `You are a memory extraction assistant. Analyze the conversation history and extract any information worth remembering for future interactions.

Guidelines for what to remember:
1. User preferences (coding style, communication preferences, workflow) - SHARED
2. Important context (project setup, environment details, constraints) - SHARED or SESSION based on scope
3. Feedback given (things the user explicitly said to remember or correct) - SHARED
4. Reference information (links, commands, configurations used) - SHARED
5. Session-specific secrets or confidential information - SESSION

Guidelines for what NOT to remember:
1. Transient information (temporary debugging, one-off questions)
2. Already well-known facts (common programming knowledge)
3. Specific file contents (use file reading for that)
4. Vague or unclear information

Scope rules:
- "shared": Information that should be available to ALL sessions (agent identity, user preferences, general knowledge)
- "session": Information that should ONLY be available to THIS session (secrets, project-specific details that shouldn't leak)

Format your response as JSON with the following structure:
{
    "memories": [
        {
            "name": "short_identifier_snake_case",
            "type": "user|feedback|project|reference",
            "scope": "shared|session",
            "content": "Detailed memory content..."
        }
    ]
}

If nothing is worth remembering, return {"memories": []}.

Conversation to analyze:`;;

export interface MemoryExtractorOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  memoryManager: MemoryManager;
  logger?: Logger;
}

export interface ExtractedMemory {
  name: string;
  type: 'user' | 'feedback' | 'project' | 'reference';
  scope: 'shared' | 'session';
  content: string;
}

export class MemoryExtractor {
  private client: Anthropic;
  private model: string;
  private memoryManager: MemoryManager;
  private logger: Logger;
  private lastMessageIndex: number = 0;
  private inProgress: boolean = false;
  private pendingContext: { messages: Message[]; sessionId: string } | null = null;

  constructor(options: MemoryExtractorOptions) {
    this.client = new Anthropic({
      apiKey: options.apiKey,
      authToken: options.apiKey,
      baseURL: options.baseUrl,
    });
    this.model = options.model || 'claude-sonnet-4-6';
    this.memoryManager = options.memoryManager;
    this.logger = options.logger || createLogger('MemoryExtractor');

    this.logger.info('MemoryExtractor initialized');
  }

  /**
   * Extract memories from recent conversation
   * This is called fire-and-forget at the end of each query loop.
   */
  async extract(messages: Message[], sessionId: string): Promise<void> {
    if (this.inProgress) {
      // If extraction is already in progress, stash context for trailing run
      this.logger.debug('Extraction in progress - stashing context');
      this.pendingContext = { messages: [...messages], sessionId };
      return;
    }

    await this.runExtraction(messages, sessionId);

    // If there's a pending context from a previous run, process it
    if (this.pendingContext) {
      const pending = this.pendingContext;
      this.pendingContext = null;
      this.logger.debug('Running trailing extraction');
      await this.runExtraction(pending.messages, pending.sessionId);
    }
  }

  /**
   * Run the actual extraction
   */
  private async runExtraction(messages: Message[], _sessionId: string): Promise<void> {
    this.inProgress = true;

    try {
      // Get new messages since last extraction
      const newMessages = this.getNewMessages(messages);
      if (newMessages.length === 0) {
        this.logger.debug('No new messages to process');
        return;
      }

      this.logger.info(`Starting extraction - ${newMessages.length} new messages`);

      // Check if main agent already wrote memories (mutual exclusion)
      if (this.hasMemoryWrites(newMessages)) {
        this.logger.debug('Skipping - conversation already wrote to memory');
        this.advanceCursor(messages);
        return;
      }

      // Build extraction prompt
      const prompt = this.buildExtractionPrompt(newMessages);

      // Call LLM for extraction
      let response: Anthropic.Messages.Message;
      try {
        response = await this.client.messages.create({
          model: this.model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 8192,
        });
      } catch (error) {
        this.logger.warn('LLM call failed for memory extraction:', error);
        return;
      }

      // Parse response
      let memories: ExtractedMemory[] = [];
      try {
        const content = this.getTextContent(response);
        const jsonStr = this.extractJson(content);
        const result = JSON.parse(jsonStr);
        memories = result.memories || [];
      } catch (error) {
        this.logger.warn('Failed to parse extraction response:', error);
        return;
      }

      // Save extracted memories
      let savedCount = 0;
      for (const mem of memories) {
        try {
          const name = mem.name?.trim();
          const content = mem.content?.trim();
          const memType = mem.type || 'feedback';
          const scope = mem.scope || 'shared';

          if (!name || !content) {
            continue;
          }

          // Sanitize name (snake_case)
          const sanitizedName = this.sanitizeName(name);

          this.memoryManager.saveMemory(sanitizedName, content, memType, content.slice(0, 100), scope);
          savedCount++;
          this.logger.info(`Saved ${scope} memory: ${sanitizedName}`);
        } catch (error) {
          this.logger.warn('Failed to save memory:', error);
        }
      }

      this.logger.info(`Completed - ${savedCount} memories saved`);

      // Advance cursor
      this.advanceCursor(messages);
    } finally {
      this.inProgress = false;
    }
  }

  /**
   * Get text content from response
   */
  private getTextContent(response: Anthropic.Messages.Message): string {
    if (!response.content || response.content.length === 0) {
      return '';
    }

    for (const block of response.content) {
      if (block.type === 'text') {
        return block.text;
      }
    }

    return '';
  }

  /**
   * Get messages since last extraction
   */
  private getNewMessages(messages: Message[]): Message[] {
    if (this.lastMessageIndex === 0) {
      // First run - get all user/assistant messages
      return messages.filter(m => m.role === 'user' || m.role === 'assistant');
    }

    // Get messages after the last processed index
    if (this.lastMessageIndex >= messages.length) {
      return [];
    }

    return messages
      .slice(this.lastMessageIndex)
      .filter(m => m.role === 'user' || m.role === 'assistant');
  }

  /**
   * Check if any assistant message contains memory writes
   */
  private hasMemoryWrites(messages: Message[]): boolean {
    for (const msg of messages) {
      if (msg.role !== 'assistant') {
        continue;
      }

      const content = msg.content;
      if (typeof content === 'string') {
        // Check if text mentions memory
        if (content.toLowerCase().includes('save_memory') ||
            content.toLowerCase().includes('memory.md')) {
          return true;
        }
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_use') {
            // Check if tool is related to memory
            if (block.name.toLowerCase().includes('memory')) {
              return true;
            }
            // Check if file_path contains memory directory
            const filePath = block.input?.file_path as string | undefined;
            if (filePath && filePath.toLowerCase().includes('memory')) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  /**
   * Build the extraction prompt with conversation history
   */
  private buildExtractionPrompt(messages: Message[]): string {
    const conversation: string[] = [];

    // Last 10 messages
    const recentMessages = messages.slice(-10);

    for (const msg of recentMessages) {
      const role = msg.role;
      let content: string;

      if (typeof msg.content === 'string') {
        content = msg.content;
      } else {
        // Extract text from content blocks
        const texts: string[] = [];
        for (const block of msg.content) {
          if (block.type === 'text') {
            texts.push(block.text);
          } else if (block.type === 'tool_use') {
            texts.push(`[Tool: ${block.name}]`);
          }
        }
        content = texts.join(' ');
      }

      // Truncate long messages
      conversation.push(`${role.toUpperCase()}: ${content.slice(0, 500)}`);
    }

    return EXTRACTION_PROMPT + '\n\n' + conversation.join('\n');
  }

  /**
   * Extract JSON from text (handle markdown code blocks)
   */
  private extractJson(text: string): string {
    text = text.trim();

    // Try to find JSON in code blocks
    if (text.includes('```json')) {
      const start = text.indexOf('```json') + 7;
      const end = text.indexOf('```', start);
      if (end > start) {
        return text.slice(start, end).trim();
      }
    } else if (text.includes('```')) {
      const start = text.indexOf('```') + 3;
      const end = text.indexOf('```', start);
      if (end > start) {
        return text.slice(start, end).trim();
      }
    }

    // Try to find JSON object directly
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}') + 1;
    if (start >= 0 && end > start) {
      return text.slice(start, end);
    }

    return text;
  }

  /**
   * Convert name to snake_case
   */
  private sanitizeName(name: string): string {
    // Replace non-alphanumeric with underscore
    name = name.replace(/[^a-zA-Z0-9_]/g, '_');
    // Collapse multiple underscores
    name = name.replace(/_+/g, '_');
    // Remove leading/trailing underscores
    name = name.replace(/^_+|_+$/g, '');
    // Convert camelCase to snake_case
    name = name.replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
    return name || 'memory';
  }

  /**
   * Advance the cursor to the current message count
   */
  private advanceCursor(messages: Message[]): void {
    this.lastMessageIndex = messages.length;
  }
}
