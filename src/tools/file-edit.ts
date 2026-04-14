/**
 * FileEdit tool - Edit file contents using string replacement
 * Reference: shenbi-agent-sdk file_edit.py
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { buildTool, errorResult } from './base.js';

export const FileEditTool = buildTool({
  name: 'FileEdit',
  description: 'Edit a file by replacing a specific string with another string. Use this for precise edits.',
  parameters: {
    type: 'object',
    properties: {
      file_path: {
        type: 'string',
        description: 'The absolute path of the file to edit',
      },
      old_string: {
        type: 'string',
        description: 'The string to replace (must match exactly)',
      },
      new_string: {
        type: 'string',
        description: 'The replacement string',
      },
    },
    required: ['file_path', 'old_string', 'new_string'],
  },
  execute: async (input) => {
    const filePath = input.file_path as string;
    const oldString = input.old_string as string;
    const newString = input.new_string as string;

    try {
      if (!existsSync(filePath)) {
        return errorResult(`File not found: ${filePath}`);
      }

      const content = readFileSync(filePath, 'utf-8');

      if (!content.includes(oldString)) {
        return errorResult(`Old string not found in file: ${oldString.slice(0, 50)}...`);
      }

      // Count occurrences
      const occurrences = content.split(oldString).length - 1;
      if (occurrences > 1) {
        return errorResult(`Found ${occurrences} occurrences of the old string. Please be more specific.`);
      }

      const newContent = content.replace(oldString, newString);
      writeFileSync(filePath, newContent, 'utf-8');

      return {
        content: {
          file_path: filePath,
          success: true,
          replaced: oldString.slice(0, 100),
          with: newString.slice(0, 100),
        },
      };
    } catch (error) {
      return errorResult(`Failed to edit file: ${error}`);
    }
  },
});
