/**
 * Bash tool - Execute shell commands
 * Reference: shenbi-agent-sdk bash.py
 */

import { spawn } from 'child_process';
import { buildTool, errorResult } from './base.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('BashTool');

// Read-only commands that are generally safe
const READONLY_COMMANDS = new Set([
  'ls', 'cat', 'head', 'tail', 'grep', 'find', 'wc', 'pwd', 'echo',
  'whoami', 'uname', 'id', 'date', 'which', 'sort', 'uniq', 'diff', 'file', 'stat',
  'git', 'npm', 'node', 'python', 'python3', 'pnpm', 'yarn',
]);

// Destructive commands that need caution
const DESTRUCTIVE_COMMANDS = new Set([
  'rm', 'mv', 'cp', 'dd', 'chmod', 'chown', 'rmdir', 'mkdir', 'touch',
]);

// Dangerous patterns
const DANGEROUS_PATTERNS = [
  /`[^`]*`/,           // Backtick substitution
  /\$\([^)]*\)/,       // $(command) substitution
  />\s*[^>]/,          // Output redirection
  /2>&1/,              // Stderr redirection
  /\|\s*/,             // Pipes
  /&&/,                // AND operator
  /\|\|/,              // OR operator
  /;/,                 // Command separator
];

function analyzeCommand(command: string): { isReadOnly: boolean; warnings: string[] } {
  const warnings: string[] = [];
  let isReadOnly = true;

  // Check for dangerous patterns
  for (const pattern of DANGEROUS_PATTERNS) {
    if (pattern.test(command)) {
      warnings.push(`Command contains potentially dangerous pattern: ${pattern}`);
      isReadOnly = false;
    }
  }

  // Extract base command
  const baseCmd = command.trim().split(/\s+/)[0];

  if (DESTRUCTIVE_COMMANDS.has(baseCmd)) {
    warnings.push(`Command '${baseCmd}' can modify files`);
    isReadOnly = false;
  } else if (!READONLY_COMMANDS.has(baseCmd)) {
    warnings.push(`Unknown command '${baseCmd}'`);
    isReadOnly = false;
  }

  return { isReadOnly, warnings };
}

export const BashTool = buildTool({
  name: 'Bash',
  description: 'Execute a shell command (bash). Use this for system operations like listing files, running tests, etc. Be careful with destructive commands.',
  parameters: {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description: 'The shell command to execute',
      },
      timeout: {
        type: 'integer',
        description: 'Timeout in milliseconds (default: 60000)',
      },
    },
    required: ['command'],
  },
  execute: async (input) => {
    const command = input.command as string;
    const timeout = (input.timeout as number) || 60000;

    logger.info(`Executing bash command: ${command}`);

    // Analyze command for safety
    const analysis = analyzeCommand(command);

    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      const errorChunks: Buffer[] = [];

      const child = spawn('bash', ['-c', command], {
        cwd: process.cwd(),
        env: process.env,
      });

      const timeoutId = setTimeout(() => {
        child.kill('SIGTERM');
        resolve(errorResult(`Command timed out after ${timeout}ms`));
      }, timeout);

      child.stdout.on('data', (data) => {
        chunks.push(data);
      });

      child.stderr.on('data', (data) => {
        errorChunks.push(data);
      });

      child.on('close', (code) => {
        clearTimeout(timeoutId);

        const stdout = Buffer.concat(chunks).toString('utf-8');
        const stderr = Buffer.concat(errorChunks).toString('utf-8');

        const output = stdout || stderr;
        const truncated = output.length > 10000
          ? output.slice(0, 10000) + '\n... (truncated)'
          : output;

        const result = {
          content: {
            command,
            exit_code: code,
            stdout: truncated,
            stderr: stderr || undefined,
            warnings: analysis.warnings.length > 0 ? analysis.warnings : undefined,
          },
          isError: code !== 0,
        };

        logger.info(`Command completed with exit code: ${code}`);
        resolve(result);
      });

      child.on('error', (error) => {
        clearTimeout(timeoutId);
        logger.error(`Child process error:`, error);
        resolve(errorResult(`Failed to execute command: ${error.message}`));
      });
    });
  },
});
