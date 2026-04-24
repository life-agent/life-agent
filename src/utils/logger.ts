/**
 * Logger utility
 * Using pino for structured logging with optional file output per agent
 */

import pino from 'pino';
import { createWriteStream } from 'fs';
import { dirname } from 'path';
import { mkdirSync } from 'fs';

export interface Logger {
  debug: (msg: string, ...args: unknown[]) => void;
  info: (msg: string, ...args: unknown[]) => void;
  warn: (msg: string, ...args: unknown[]) => void;
  error: (msg: string, ...args: unknown[]) => void;
}

/**
 * Serialize error object to plain object for logging
 * Captures all enumerable properties including custom error fields
 */
export function serializeError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const serialized: Record<string, unknown> = {
      name: error.name,
      message: error.message,
      stack: error.stack,
    };

    // Capture all enumerable properties (like Anthropic API error fields)
    for (const key of Object.keys(error)) {
      if (!(key in serialized)) {
        serialized[key] = (error as unknown as Record<string, unknown>)[key];
      }
    }

    return serialized;
  }

  if (typeof error === 'object' && error !== null) {
    return error as Record<string, unknown>;
  }

  return { value: String(error) };
}

export interface FileLoggerOptions {
  name: string;
  logFilePath?: string;
  level?: string;
}

/**
 * Create a console-only logger (original behavior)
 */
export function createLogger(name: string): Logger {
  return pino({
    name,
    level: process.env.LOG_LEVEL || 'info',
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'yyyy-mm-dd HH:MM:ss.l',
        ignore: 'pid,hostname',
      },
    },
  }) as Logger;
}

/**
 * Create a logger that writes to both console and file
 * Used for per-agent logging
 */
export function createFileLogger(options: FileLoggerOptions): Logger {
  const { name, logFilePath, level = process.env.LOG_LEVEL || 'info' } = options;

  // If no log file path, fall back to console-only logger
  if (!logFilePath) {
    return createLogger(name);
  }

  // Ensure log directory exists
  const logDir = dirname(logFilePath);
  try {
    mkdirSync(logDir, { recursive: true });
  } catch {
    // Directory might already exist
  }

  // Create file stream
  const fileStream = createWriteStream(logFilePath, { flags: 'a' });

  // Create multi-transport logger
  const logger = pino(
    {
      name,
      level,
      base: { name },
    },
    pino.multistream([
      // Console output with pretty printing
      {
        stream: pino.transport({
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'yyyy-mm-dd HH:MM:ss.l',
            ignore: 'pid,hostname',
          },
        }),
      },
      // File output (JSON format for easier parsing)
      {
        stream: fileStream,
      },
    ])
  );

  return logger as Logger;
}
