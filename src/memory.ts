/**
 * Memory Manager - Two-level memory system (shared + session-private)
 *
 * Features:
 * 1. Agent isolation - each agent has its own memory space
 * 2. Two-level memory:
 *    - Shared: ~/.life/agents/{agentId}/memory/ (all sessions can access)
 *    - Session-private: ~/.life/agents/{agentId}/sessions/{sessionId}/memory/ (only this session)
 * 3. Auto-load MEMORY.md from both levels
 * 4. Truncate to maxLines/maxBytes
 * 5. Inject into System Prompt with scope annotations
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import type { Logger } from './types.js';

export interface Memory {
  name: string;
  file: string;
  description: string;
  memoryDir: string;
  scope: 'shared' | 'session';
}

export interface MemoryManagerOptions {
  rootDir: string;
  agentId: string;
  agentName?: string;
  sessionId?: string;
  maxLines?: number;
  maxBytes?: number;
  logger?: Logger;
}

export class MemoryManager {
  private rootDir: string;
  private agentId: string;
  private agentName?: string;
  private sessionId?: string;
  private maxLines: number;
  private maxBytes: number;
  private logger?: Logger;
  private sharedMemoryDir: string;
  private sessionMemoryDir?: string;

  constructor(options: MemoryManagerOptions) {
    this.rootDir = options.rootDir;
    this.agentId = options.agentId;
    this.agentName = options.agentName;
    this.sessionId = options.sessionId;
    this.maxLines = options.maxLines ?? 200;
    this.maxBytes = options.maxBytes ?? 25000;
    this.logger = options.logger;

    // Set up shared memory directory (always available)
    this.sharedMemoryDir = join(this.rootDir, 'agents', this.agentId, 'memory');

    // Set up session memory directory if sessionId provided
    this.updateSessionMemoryDir();

    // Ensure shared memory directory exists
    if (!existsSync(this.sharedMemoryDir)) {
      mkdirSync(this.sharedMemoryDir, { recursive: true });
    }

    this.logger?.info(`MemoryManager initialized for agent ${this.agentId}`);
  }

  /**
   * Update the current session ID
   * Call this when switching sessions
   */
  setSessionId(sessionId: string | undefined): void {
    this.sessionId = sessionId;
    this.updateSessionMemoryDir();
    this.logger?.info(`Session memory updated: ${sessionId || 'none'}`);
  }

  /**
   * Update session memory directory based on current sessionId
   */
  private updateSessionMemoryDir(): void {
    if (this.sessionId) {
      this.sessionMemoryDir = join(this.rootDir, 'agents', this.agentId, 'sessions', this.sessionId, 'memory');
      // Ensure session memory directory exists
      if (!existsSync(this.sessionMemoryDir)) {
        mkdirSync(this.sessionMemoryDir, { recursive: true });
      }
    } else {
      this.sessionMemoryDir = undefined;
    }
  }

  /**
   * Load memory content for System Prompt injection
   * Loads identity.md first (highest priority), then shared and session-private memories
   * @param sessionId Optional session ID to load private memories for (defaults to current session)
   */
  loadForPrompt(sessionId?: string): string {
    const parts: string[] = [];

    // Load identity.md first (core identity - highest priority)
    const identityContent = this.loadIdentity();
    if (identityContent) {
      parts.push(identityContent);
    }

    // Load shared memories
    const sharedContent = this.loadMemoryFromDir(this.sharedMemoryDir, 'shared');
    if (sharedContent) {
      parts.push(`## Shared Memories (all sessions)\n${sharedContent}`);
    }

    // Determine which session memory to load
    const targetSessionDir = sessionId
      ? join(this.rootDir, 'agents', this.agentId, 'sessions', sessionId, 'memory')
      : this.sessionMemoryDir;

    // Load session-private memories
    if (targetSessionDir && existsSync(targetSessionDir)) {
      const sessionContent = this.loadMemoryFromDir(targetSessionDir, 'session');
      if (sessionContent) {
        parts.push(`## Session-Private Memories (this session only)\n${sessionContent}`);
      }
    }

    return parts.join('\n\n');
  }

  /**
   * Load memory from a specific directory
   */
  private loadMemoryFromDir(memoryDir: string, scope: 'shared' | 'session'): string {
    const memoryMd = join(memoryDir, 'MEMORY.md');
    if (!existsSync(memoryMd)) {
      return '';
    }

    try {
      const content = readFileSync(memoryMd, 'utf-8');
      const lines = content.split('\n');
      const result: string[] = [];
      let totalLines = 0;
      let totalBytes = 0;
      let truncated = false;

      // Budget is split between shared and session
      const budgetLines = Math.floor(this.maxLines / 2);
      const budgetBytes = Math.floor(this.maxBytes / 2);

      for (const line of lines) {
        const lineBytes = Buffer.byteLength(line, 'utf-8');
        if (totalLines >= budgetLines || totalBytes + lineBytes > budgetBytes) {
          truncated = true;
          break;
        }

        result.push(line);
        totalLines++;
        totalBytes += lineBytes;
      }

      if (truncated) {
        result.push(`... (${scope}: ${totalLines}+ more lines)`);
      }

      this.logger?.info(`Loaded ${scope} memory: ${totalLines} lines, ${totalBytes} bytes`);

      return result.join('\n');
    } catch (e) {
      this.logger?.warn(`Failed to read ${memoryMd}:`, e);
      return '';
    }
  }

  /**
   * Load identity.md - the agent's core identity/personality
   * This is loaded with highest priority (first in prompt)
   */
  private loadIdentity(): string {
    const identityPath = join(this.rootDir, 'agents', this.agentId, 'identity.md');

    // Build the identity header with name (immutable)
    const identityHeader = this.agentName
      ? `## Your Name\n\n你的名字是：${this.agentName}\n**重要：这个名字是系统设定的，不可更改。**\n\n`
      : '';

    if (!existsSync(identityPath)) {
      // Return just the name header if no identity.md exists
      return identityHeader ? `## Core Identity & Soul\n${identityHeader}` : '';
    }

    try {
      const content = readFileSync(identityPath, 'utf-8');
      if (content.trim()) {
        this.logger?.info(`Loaded identity.md for agent ${this.agentId}`);
        return `## Core Identity & Soul\n${identityHeader}${content}`;
      }
      return identityHeader ? `## Core Identity & Soul\n${identityHeader}` : '';
    } catch (e) {
      this.logger?.warn(`Failed to read identity.md:`, e);
      return identityHeader ? `## Core Identity & Soul\n${identityHeader}` : '';
    }
  }

  /**
   * Get formatted memory text for System Prompt injection
   */
  getInjectionText(): string {
    const content = this.loadForPrompt();
    if (!content) {
      return '';
    }
    return `\n<memory>\n${content}\n</memory>\n`;
  }

  /**
   * Save memory using two-step process
   * @param scope 'shared' (all sessions) or 'session' (this session only)
   */
  saveMemory(
    name: string,
    content: string,
    memType: string = 'feedback',
    description?: string,
    scope: 'shared' | 'session' = 'shared'
  ): string {
    // Determine target directory
    let memoryDir: string;
    if (scope === 'session') {
      if (!this.sessionMemoryDir) {
        throw new Error('Cannot save session-private memory: no sessionId provided');
      }
      memoryDir = this.sessionMemoryDir;
    } else {
      memoryDir = this.sharedMemoryDir;
    }

    // Ensure directory exists
    if (!existsSync(memoryDir)) {
      mkdirSync(memoryDir, { recursive: true });
    }

    // Step 1: Write topic file
    const topicFile = join(memoryDir, `${name}.md`);
    const desc = description || content.slice(0, 100).replace(/\n/g, ' ').trim();

    const frontmatter = {
      name,
      description: desc,
      type: memType,
      scope,
    };
    this.writeTopicFile(topicFile, frontmatter, content);
    this.logger?.info(`Saved ${scope} memory topic: ${topicFile}`);

    // Step 2: Update MEMORY.md index
    this.updateIndex(name, topicFile, desc, scope);

    return topicFile;
  }

  /**
   * Write topic file with YAML frontmatter
   */
  private writeTopicFile(path: string, frontmatter: Record<string, string>, content: string): void {
    const lines: string[] = ['---'];
    for (const [key, value] of Object.entries(frontmatter)) {
      lines.push(`${key}: ${value}`);
    }
    lines.push('---', '', content);
    writeFileSync(path, lines.join('\n'), 'utf-8');
  }

  /**
   * Update MEMORY.md index with new entry
   */
  private updateIndex(name: string, topicFile: string, description: string, scope: 'shared' | 'session'): void {
    const memoryDir = dirname(topicFile);
    const memoryMd = join(memoryDir, 'MEMORY.md');

    // Truncate description to ~150 chars
    const desc = description.length > 150 ? description.slice(0, 147) + '...' : description;
    const indexLine = `- [${name}](${topicFile.split('/').pop()}) — ${desc}`;

    // Read existing content
    let lines: string[];
    if (existsSync(memoryMd)) {
      lines = readFileSync(memoryMd, 'utf-8').split('\n');
    } else {
      lines = scope === 'session' ? ['# Session Memory', ''] : ['# Memory', ''];
    }

    // Find and update existing entry, or append
    let updated = false;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith(`- [${name}]`)) {
        lines[i] = indexLine;
        updated = true;
        break;
      }
    }

    if (!updated) {
      lines.push(indexLine);
    }

    writeFileSync(memoryMd, lines.join('\n'), 'utf-8');
    this.logger?.info(`Updated ${scope} memory index: ${memoryMd}`);
  }

  /**
   * List all memories from both shared and session-private MEMORY.md indices
   */
  listMemories(): Memory[] {
    const memories: Memory[] = [];

    // List shared memories
    memories.push(...this.listMemoriesFromDir(this.sharedMemoryDir, 'shared'));

    // List session-private memories
    if (this.sessionMemoryDir && existsSync(this.sessionMemoryDir)) {
      memories.push(...this.listMemoriesFromDir(this.sessionMemoryDir, 'session'));
    }

    return memories;
  }

  /**
   * List memories from a specific directory
   */
  private listMemoriesFromDir(memoryDir: string, scope: 'shared' | 'session'): Memory[] {
    const memories: Memory[] = [];
    const memoryMd = join(memoryDir, 'MEMORY.md');

    if (!existsSync(memoryMd)) {
      return memories;
    }

    try {
      const content = readFileSync(memoryMd, 'utf-8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.startsWith('- [')) {
          // Parse: - [name](file.md) — description
          const match = trimmed.match(/^- \[([^\]]+)\]\(([^)]+)\)\s*—\s*(.+)?$/);
          if (match) {
            memories.push({
              name: match[1],
              file: match[2],
              description: match[3] || '',
              memoryDir,
              scope,
            });
          }
        }
      }
    } catch (e) {
      this.logger?.warn(`Failed to parse ${memoryMd}:`, e);
    }

    return memories;
  }

  /**
   * Get full content of a specific memory
   * Searches both shared and session-private directories
   */
  getMemoryContent(name: string, scope?: 'shared' | 'session'): string | null {
    // If scope is specified, only search that scope
    if (scope) {
      const memoryDir = scope === 'shared' ? this.sharedMemoryDir : this.sessionMemoryDir;
      if (memoryDir) {
        return this.getMemoryContentFromDir(memoryDir, name);
      }
      return null;
    }

    // Otherwise, search session-private first, then shared
    if (this.sessionMemoryDir) {
      const content = this.getMemoryContentFromDir(this.sessionMemoryDir, name);
      if (content) return content;
    }

    return this.getMemoryContentFromDir(this.sharedMemoryDir, name);
  }

  /**
   * Get memory content from a specific directory
   */
  private getMemoryContentFromDir(memoryDir: string, name: string): string | null {
    const topicFile = join(memoryDir, `${name}.md`);
    if (existsSync(topicFile)) {
      try {
        const content = readFileSync(topicFile, 'utf-8');
        // Remove frontmatter
        if (content.startsWith('---')) {
          const parts = content.split('---', 3);
          if (parts.length >= 3) {
            return parts[2].trim();
          }
        }
        return content;
      } catch (e) {
        this.logger?.warn(`Failed to read ${topicFile}:`, e);
      }
    }
    return null;
  }

  /**
   * Delete a memory (topic file and index entry)
   * Searches both shared and session-private directories
   */
  deleteMemory(name: string, scope?: 'shared' | 'session'): boolean {
    let deleted = false;

    // If scope is specified, only delete from that scope
    if (scope) {
      const memoryDir = scope === 'shared' ? this.sharedMemoryDir : this.sessionMemoryDir;
      if (memoryDir) {
        return this.deleteMemoryFromDir(memoryDir, name);
      }
      return false;
    }

    // Otherwise, try to delete from both
    deleted = this.deleteMemoryFromDir(this.sharedMemoryDir, name) || deleted;

    if (this.sessionMemoryDir) {
      deleted = this.deleteMemoryFromDir(this.sessionMemoryDir, name) || deleted;
    }

    return deleted;
  }

  /**
   * Delete memory from a specific directory
   */
  private deleteMemoryFromDir(memoryDir: string, name: string): boolean {
    let deleted = false;

    // Delete topic file
    const topicFile = join(memoryDir, `${name}.md`);
    if (existsSync(topicFile)) {
      try {
        unlinkSync(topicFile);
        this.logger?.info(`Deleted memory topic: ${topicFile}`);
        deleted = true;
      } catch (e) {
        this.logger?.warn(`Failed to delete ${topicFile}:`, e);
      }
    }

    // Update index
    const memoryMd = join(memoryDir, 'MEMORY.md');
    if (existsSync(memoryMd)) {
      try {
        const lines = readFileSync(memoryMd, 'utf-8').split('\n');
        const newLines = lines.filter(line => !line.startsWith(`- [${name}]`));
        if (newLines.length !== lines.length) {
          writeFileSync(memoryMd, newLines.join('\n'), 'utf-8');
          this.logger?.info(`Removed ${name} from index: ${memoryMd}`);
        }
      } catch (e) {
        this.logger?.warn(`Failed to update ${memoryMd}:`, e);
      }
    }

    return deleted;
  }
}
