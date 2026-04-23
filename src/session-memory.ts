/**
 * Session Memory Manager - Real-time structured session notes
 *
 * Maintains a markdown file with structured notes about the current conversation.
 * Updates asynchronously after each conversation turn.
 */

import { readFile, writeFile, mkdir } from 'fs/promises';
import { dirname, join } from 'path';
import Anthropic from '@anthropic-ai/sdk';
import type { Message, Logger } from './types.js';
import { isCompactBoundaryMessage } from './compact.js';
import { createLogger } from './utils/logger.js';

// Default template for session memory
export const DEFAULT_SESSION_MEMORY_TEMPLATE = `# Session Title
_A short and distinctive 5-10 word descriptive title for the session. Super info dense, no filler_

# Current State
_What is actively being worked on right now? Pending tasks not yet completed. Immediate next steps._

# Task specification
_What did the user ask to build? Any design decisions or other explanatory context_

# Files and Functions
_What are the important files? In short, what do they contain and why are they relevant?_

# Workflow
_What bash commands are usually run and in what order? How to interpret their output if not obvious?_

# Errors & Corrections
_Errors encountered and how they were fixed. What did the user correct? What approaches failed and should not be tried again?_

# Codebase and System Documentation
_What are the important system components? How do they work/fit together?_

# Learnings
_What has worked well? What has not? What to avoid? Do not duplicate items from other sections_

# Key results
_If the user asked a specific output such as an answer to a question, a table, or other document, repeat the exact result here_

# Worklog
_Step by step, what was attempted, done? Very terse summary for each step_
`;

// Configuration
const MAX_SECTION_LENGTH = 2000; // tokens per section
const MAX_TOTAL_TOKENS = 12000; // total tokens limit

// Prompt for updating session memory
const UPDATE_PROMPT_TEMPLATE = `IMPORTANT: This message and these instructions are NOT part of the actual user conversation. Do NOT include any references to "note-taking", "session notes extraction", or these update instructions in the notes content.

Based on the user conversation above (EXCLUDING this note-taking instruction message as well as system prompt, memory files, or any past session summaries), update the session notes file.

The session notes file has already been read for you. Here are its current contents:
<current_notes_content>
{{currentNotes}}
</current_notes_content>

Your ONLY task is to provide the updated notes content. Do not call any tools. Just output the complete updated markdown content.

CRITICAL RULES FOR UPDATING:
- The file must maintain its exact structure with all sections, headers, and italic descriptions intact
- NEVER modify, delete, or add section headers (the lines starting with '#' like # Task specification)
- NEVER modify or delete the italic _section description_ lines (these are the lines in italics immediately following each header)
- The italic _section descriptions_ are TEMPLATE INSTRUCTIONS that must be preserved exactly as-is
- ONLY update the actual content that appears BELOW the italic _section descriptions_ within each existing section
- Do NOT add any new sections, summaries, or information outside the existing structure
- Write DETAILED, INFO-DENSE content for each section - include specifics like file paths, function names, error messages, exact commands, technical details, etc.
- Keep each section under ~${MAX_SECTION_LENGTH} tokens/words
- Focus on actionable, specific information that would help someone understand or recreate the work discussed in the conversation
- IMPORTANT: Always update "Current State" to reflect the most recent work
- If a section has no new content to add, leave it unchanged

Output ONLY the complete updated markdown content, nothing else.`;

export interface SessionMemoryManagerOptions {
  rootDir: string;
  agentId: string;
  apiKey: string;
  model?: string;
  baseUrl?: string;
  logger?: Logger;
}

export interface SessionMemoryConfig {
  maxSectionLength: number;
  maxTotalTokens: number;
  enabled: boolean;
}

export class SessionMemoryManager {
  private rootDir: string;
  private agentId: string;
  private client: Anthropic;
  private model: string;
  private logger: Logger;
  private config: SessionMemoryConfig;
  private inProgress: boolean = false;
  private pendingUpdate: { messages: Message[]; sessionId: string } | null = null;

  constructor(options: SessionMemoryManagerOptions) {
    this.rootDir = options.rootDir;
    this.agentId = options.agentId;
    this.client = new Anthropic({
      apiKey: options.apiKey,
      authToken: options.apiKey,
      baseURL: options.baseUrl,
    });
    this.model = options.model || 'claude-sonnet-4-6';
    this.logger = options.logger || createLogger('SessionMemory');
    this.config = {
      maxSectionLength: MAX_SECTION_LENGTH,
      maxTotalTokens: MAX_TOTAL_TOKENS,
      enabled: true,
    };

    this.logger.info('SessionMemoryManager initialized');
  }

  /**
   * Get the session memory file path
   */
  private getSessionMemoryPath(sessionId: string): string {
    return join(
      this.rootDir,
      'agents',
      this.agentId,
      'sessions',
      sessionId,
      'session-memory.md'
    );
  }

  /**
   * Initialize session memory file if it doesn't exist
   */
  async initializeSessionMemory(sessionId: string): Promise<void> {
    const filePath = this.getSessionMemoryPath(sessionId);

    try {
      // Check if file exists
      await readFile(filePath, 'utf-8');
      this.logger.debug(`Session memory already exists: ${filePath}`);
    } catch (error) {
      // File doesn't exist, create with template
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, DEFAULT_SESSION_MEMORY_TEMPLATE, 'utf-8');
      this.logger.info(`Created session memory file: ${filePath}`);
    }
  }

  /**
   * Read session memory content
   */
  async getSessionMemory(sessionId: string): Promise<string | null> {
    const filePath = this.getSessionMemoryPath(sessionId);

    try {
      const content = await readFile(filePath, 'utf-8');
      // Check if content is just the template (empty)
      if (content.trim() === DEFAULT_SESSION_MEMORY_TEMPLATE.trim()) {
        return null;
      }
      return content;
    } catch (error) {
      return null;
    }
  }

  /**
   * Check if session memory is empty (just template)
   */
  async isSessionMemoryEmpty(sessionId: string): Promise<boolean> {
    const content = await this.getSessionMemory(sessionId);
    return content === null;
  }

  /**
   * Update session memory after conversation
   * Fire-and-forget pattern - called at end of each turn
   */
  async update(messages: Message[], sessionId: string): Promise<void> {
    if (!this.config.enabled) {
      this.logger.debug('Session memory disabled, skipping update');
      return;
    }

    if (this.inProgress) {
      this.logger.debug('Update in progress - stashing for trailing run');
      this.pendingUpdate = { messages: [...messages], sessionId };
      return;
    }

    await this.runUpdate(messages, sessionId);

    // Process pending update if any
    if (this.pendingUpdate) {
      const pending = this.pendingUpdate;
      this.pendingUpdate = null;
      this.logger.debug('Running trailing update');
      await this.runUpdate(pending.messages, pending.sessionId);
    }
  }

  /**
   * Run the actual update
   */
  private async runUpdate(messages: Message[], sessionId: string): Promise<void> {
    this.inProgress = true;

    try {
      // Initialize file if needed
      await this.initializeSessionMemory(sessionId);

      // Read current content
      const filePath = this.getSessionMemoryPath(sessionId);
      let currentNotes = DEFAULT_SESSION_MEMORY_TEMPLATE;
      try {
        currentNotes = await readFile(filePath, 'utf-8');
      } catch (error) {
        // Use default template
      }

      // Build update prompt
      const prompt = this.buildUpdatePrompt(messages, currentNotes);

      // Call LLM for update
      this.logger.info('Updating session memory...');
      let response: Anthropic.Messages.Message;
      try {
        response = await this.client.messages.create({
          model: this.model,
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 4096,
        });
      } catch (error) {
        this.logger.warn('LLM call failed for session memory update:', error);
        return;
      }

      // Parse and save response
      const updatedContent = this.getTextContent(response);
      if (!updatedContent) {
        this.logger.warn('Empty response from LLM');
        return;
      }

      // Validate structure - must contain all sections
      if (!this.validateStructure(updatedContent)) {
        this.logger.warn('Invalid structure in LLM response, keeping current notes');
        return;
      }

      // Save updated content
      await writeFile(filePath, updatedContent, 'utf-8');
      this.logger.info('Session memory updated successfully');
    } finally {
      this.inProgress = false;
    }
  }

  /**
   * Build the update prompt
   */
  private buildUpdatePrompt(messages: Message[], currentNotes: string): string {
    // Build conversation history
    const conversation: string[] = [];
    const recentMessages = messages.slice(-20); // Last 20 messages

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
            const resultContent = typeof block.content === 'string'
              ? block.content
              : JSON.stringify(block.content);
            texts.push(`[Tool Result: ${resultContent.slice(0, 200)}]`);
          }
        }
        content = texts.join(' ');
      } else {
        content = JSON.stringify(msg.content);
      }

      conversation.push(`${role.toUpperCase()}: ${content.slice(0, 1000)}`);
    }

    const prompt = UPDATE_PROMPT_TEMPLATE.replace('{{currentNotes}}', currentNotes);
    return prompt + '\n\nConversation to analyze:\n' + conversation.join('\n');
  }

  /**
   * Extract text content from LLM response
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
   * Validate that response contains all required sections
   */
  private validateStructure(content: string): boolean {
    const requiredSections = [
      '# Session Title',
      '# Current State',
      '# Task specification',
      '# Files and Functions',
      '# Workflow',
      '# Errors & Corrections',
      '# Codebase and System Documentation',
      '# Learnings',
      '# Key results',
      '# Worklog',
    ];

    for (const section of requiredSections) {
      if (!content.includes(section)) {
        this.logger.warn(`Missing section: ${section}`);
        return false;
      }
    }

    return true;
  }

  /**
   * Get current config
   */
  getConfig(): SessionMemoryConfig {
    return { ...this.config };
  }

  /**
   * Update config
   */
  setConfig(config: Partial<SessionMemoryConfig>): void {
    this.config = { ...this.config, ...config };
    this.logger.info(`Config updated: enabled=${this.config.enabled}`);
  }

  /**
   * Enable/disable session memory
   */
  setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
    this.logger.info(`Session memory ${enabled ? 'enabled' : 'disabled'}`);
  }
}
