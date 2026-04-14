/**
 * Grep tool - Search file contents
 * Reference: shenbi-agent-sdk grep.py
 */

import { execSync } from 'child_process';
import { buildTool, errorResult } from './base.js';

export const GrepTool = buildTool({
  name: 'Grep',
  description: 'Search for patterns in file contents using ripgrep or grep. Use this to find text in files.',
  parameters: {
    type: 'object',
    properties: {
      pattern: {
        type: 'string',
        description: 'Regex pattern to search for',
      },
      path: {
        type: 'string',
        description: 'Path to search in (file or directory)',
      },
      glob: {
        type: 'string',
        description: 'Glob pattern to filter files (e.g., "*.ts")',
      },
      limit: {
        type: 'integer',
        description: 'Maximum number of results (default: 50)',
      },
    },
    required: ['pattern', 'path'],
  },
  execute: async (input) => {
    const pattern = input.pattern as string;
    const path = input.path as string;
    const glob = input.glob as string | undefined;
    const limit = (input.limit as number) || 50;

    try {
      // Try ripgrep first, fallback to grep
      let command: string;
      const escapedPattern = pattern.replace(/"/g, '\\"');

      try {
        // Check if rg is available
        execSync('which rg', { stdio: 'ignore' });
        // Use ripgrep
        const globArg = glob ? `--glob "${glob}"` : '';
        command = `rg "${escapedPattern}" "${path}" ${globArg} -n --color=never 2>/dev/null | head -n ${limit}`;
      } catch {
        // Fallback to grep
        const includeArg = glob ? `--include="${glob}"` : '';
        command = `grep -r -n "${escapedPattern}" "${path}" ${includeArg} 2>/dev/null | head -n ${limit}`;
      }

      const output = execSync(command, { encoding: 'utf-8', cwd: process.cwd() });
      const lines = output.split('\n').filter(Boolean);

      const matches = lines.map(line => {
        const match = line.match(/^([^:]+):(\d+):(.*)$/);
        if (match) {
          return {
            file: match[1],
            line: parseInt(match[2], 10),
            content: match[3],
          };
        }
        return { file: line, line: 0, content: '' };
      });

      return {
        content: {
          pattern,
          path,
          matches,
          total: matches.length,
        },
      };
    } catch (error) {
      // Grep returns exit code 1 when no matches found
      if ((error as Error).message?.includes('exit code 1')) {
        return {
          content: {
            pattern,
            path,
            matches: [],
            total: 0,
          },
        };
      }
      return errorResult(`Failed to grep: ${error}`);
    }
  },
});
