/**
 * Glob tool - Find files matching patterns
 */

import { glob as globFn } from 'glob';
import { buildTool, errorResult } from './base.js';

export const GlobTool = buildTool({
  name: 'Glob',
  description: 'Find files matching a glob pattern. Use this to search for files by name pattern.',
  parameters: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Glob pattern to match (e.g., "**/*.ts", "src/**/*.json")',
      },
      cwd: {
        type: 'string',
        description: 'Working directory for the search (default: current directory)',
      },
      limit: {
        type: 'integer',
        description: 'Maximum number of results to return (default: 100)',
      },
    },
    required: ['pattern'],
  },
  execute: async (input) => {
    const pattern = input.pattern as string;
    const cwd = (input.cwd as string) || process.cwd();
    const limit = (input.limit as number) || 100;

    try {
      const files = await globFn(pattern, { cwd, absolute: true });
      const limited = files.slice(0, limit);

      return {
        content: {
          pattern,
          cwd,
          matches: limited,
          total: files.length,
          returned: limited.length,
        },
      };
    } catch (error) {
      return errorResult(`Failed to glob: ${error}`);
    }
  },
});
