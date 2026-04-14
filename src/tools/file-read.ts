/**
 * FileRead tool - Read file contents
 * Reference: shenbi-agent-sdk file_read.py
 */

import { readFileSync, existsSync, statSync } from 'fs';
import { buildTool, errorResult } from './base.js';

export const FileReadTool = buildTool({
  name: 'FileRead',
  description: 'Read the contents of a file at the specified path. Use this to view file contents.',
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description: 'The absolute path of the file to read',
      },
      offset: {
        type: 'integer',
        description: 'The line number to start reading from (1-indexed)',
      },
      limit: {
        type: 'integer',
        description: 'Maximum number of lines to read',
      },
    },
    required: ['file_path'],
  },
  execute: async (input) => {
    const filePath = input.file_path as string;
    const offset = (input.offset as number) || 1;
    const limit = input.limit as number | undefined;

    try {
      if (!existsSync(filePath)) {
        return errorResult(`File not found: ${filePath}`);
      }

      const stats = statSync(filePath);
      if (!stats.isFile()) {
        return errorResult(`Path is not a file: ${filePath}`);
      }

      // Read file content
      const content = readFileSync(filePath, 'utf-8');
      const lines = content.split('\n');

      // Apply offset and limit
      const startIdx = Math.max(0, offset - 1);
      let endIdx = lines.length;
      if (limit) {
        endIdx = Math.min(startIdx + limit, lines.length);
      }

      const selectedLines = lines.slice(startIdx, endIdx);
      const resultText = selectedLines.join('\n');

      return {
        content: {
          file_path: filePath,
          content: resultText,
          start_line: startIdx + 1,
          end_line: endIdx,
          total_lines: lines.length,
        },
      };
    } catch (error) {
      return errorResult(`Failed to read file: ${error}`);
    }
  },
});
