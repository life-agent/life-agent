/**
 * Memory Manager - Claude Code style automatic injection memory system
 *
 * Features:
 * 1. Auto-load MEMORY.md from cwd upwards
 * 2. Truncate to maxLines/maxBytes
 * 3. Inject into System Prompt
 * 4. Two-step save: topic file + MEMORY.md index
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'fs';
import { dirname, join, resolve } from 'path';
import type { Logger } from './types.js';

export interface Memory {
  name: string;
  file: string;
  description: string;
  memoryDir: string;
}

export interface MemoryManagerOptions {
  rootDir: string;
  maxLines?: number;
  maxBytes?: number;
  logger?: Logger;
}

export class MemoryManager {
  private rootDir: string;
  private maxLines: number;
  private maxBytes: number;
  private logger?: Logger;
  private memoryDirs: string[] = [];

  constructor(options: MemoryManagerOptions) {
    this.rootDir = options.rootDir;
    this.maxLines = options.maxLines ?? 200;
    this.maxBytes = options.maxBytes ?? 25000;
    this.logger = options.logger;

    // Find memory directories from cwd upwards
    this.memoryDirs = this.findMemoryDirs(process.cwd());
    this.logger?.info(`MemoryManager initialized with ${this.memoryDirs.length} directories`);
  }

  /**
   * Find all memory directories from cwd upwards
   */
  private findMemoryDirs(cwd: string): string[] {
    const dirs: string[] = [];
    let current = resolve(cwd);
    const rootDir = resolve(this.rootDir);

    while (true) {
      const memoryDir = join(current, '.life', 'memory');
      if (existsSync(memoryDir)) {
        dirs.push(memoryDir);
        this.logger?.debug(`Found memory directory: ${memoryDir}`);
      }

      // Stop at root
      if (current === rootDir || current === dirname(current)) {
        break;
      }
      current = dirname(current);
    }

    return dirs;
  }

  /**
   * Load memory content for System Prompt injection
   */
  loadForPrompt(): string {
    if (this.memoryDirs.length === 0) {
      return '';
    }

    const allLines: string[] = [];
    let totalLines = 0;
    let totalBytes = 0;
    let truncated = false;

    for (const memoryDir of this.memoryDirs) {
      const memoryMd = join(memoryDir, 'MEMORY.md');
      if (!existsSync(memoryMd)) {
        continue;
      }

      try {
        const content = readFileSync(memoryMd, 'utf-8');
        const lines = content.split('\n');

        for (const line of lines) {
          const lineBytes = Buffer.byteLength(line, 'utf-8');
          if (totalLines >= this.maxLines || totalBytes + lineBytes > this.maxBytes) {
            truncated = true;
            break;
          }

          allLines.push(line);
          totalLines++;
          totalBytes += lineBytes;
        }

        if (truncated) {
          break;
        }
      } catch (e) {
        this.logger?.warn(`Failed to read ${memoryMd}: ${e}`);
      }
    }

    if (truncated) {
      allLines.push(`... (${totalLines}+ more lines)`);
    }

    const content = allLines.join('\n');
    if (content) {
      this.logger?.info(`Loaded memory: ${totalLines} lines, ${totalBytes} bytes from ${this.memoryDirs.length} directories`);
    }

    return content;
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
   */
  saveMemory(
    name: string,
    content: string,
    memType: string = 'feedback',
    description?: string
  ): string {
    // Ensure default memory directory exists
    if (this.memoryDirs.length === 0) {
      const defaultDir = join(this.rootDir, 'memory');
      if (!existsSync(defaultDir)) {
        mkdirSync(defaultDir, { recursive: true });
      }
      this.memoryDirs = [defaultDir];
    }

    const memoryDir = this.memoryDirs[0];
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
    };
    this.writeTopicFile(topicFile, frontmatter, content);
    this.logger?.info(`Saved memory topic: ${topicFile}`);

    // Step 2: Update MEMORY.md index
    this.updateIndex(name, topicFile, desc);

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
  private updateIndex(name: string, topicFile: string, description: string): void {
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
      lines = ['# Memory', ''];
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
    this.logger?.info(`Updated memory index: ${memoryMd}`);
  }

  /**
   * List all memories from MEMORY.md indices
   */
  listMemories(): Memory[] {
    const memories: Memory[] = [];

    for (const memoryDir of this.memoryDirs) {
      const memoryMd = join(memoryDir, 'MEMORY.md');
      if (!existsSync(memoryMd)) {
        continue;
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
              });
            }
          }
        }
      } catch (e) {
        this.logger?.warn(`Failed to parse ${memoryMd}: ${e}`);
      }
    }

    return memories;
  }

  /**
   * Get full content of a specific memory
   */
  getMemoryContent(name: string): string | null {
    for (const memoryDir of this.memoryDirs) {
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
          this.logger?.warn(`Failed to read ${topicFile}: ${e}`);
        }
      }
    }
    return null;
  }

  /**
   * Delete a memory (topic file and index entry)
   */
  deleteMemory(name: string): boolean {
    let deleted = false;

    for (const memoryDir of this.memoryDirs) {
      // Delete topic file
      const topicFile = join(memoryDir, `${name}.md`);
      if (existsSync(topicFile)) {
        try {
          unlinkSync(topicFile);
          this.logger?.info(`Deleted memory topic: ${topicFile}`);
          deleted = true;
        } catch (e) {
          this.logger?.warn(`Failed to delete ${topicFile}: ${e}`);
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
          this.logger?.warn(`Failed to update ${memoryMd}: ${e}`);
        }
      }
    }

    return deleted;
  }
}
