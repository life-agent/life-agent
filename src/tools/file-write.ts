/**
 * FileWrite tool - Write file contents
 * Reference: shenbi-agent-sdk file_write.py
 */

import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { dirname } from 'path';
import { buildTool, errorResult } from './base.js';

export const FileWriteTool = buildTool({
  name: 'FileWrite',
  description: 'Write content to a file. Creates the file if it does not exist, overwrites if it does.',
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description: 'The absolute path of the file to write',
      },
      content: {
        type: 'string',
        description: 'The content to write to the file',
      },
    },
    required: ['file_path', 'content'],
  },
  execute: async (input) => {
    const filePath = input.file_path as string;
    const content = input.content as string;

    try {
      // Create directory if needed
      const dir = dirname(filePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }

      // Write file
      writeFileSync(filePath, content, 'utf-8');

      return {
        content: {
          file_path: filePath,
          bytes_written: Buffer.byteLength(content, 'utf-8'),
          success: true,
        },
      };
    } catch (error) {
      return errorResult(`Failed to write file: ${error}`);
    }
  },
});
