/**
 * Session Storage - Persist sessions to disk (JSONL format)
 *
 * Format:
 * - Line 1: Session metadata (JSON)
 * - Line 2+: Messages (JSON per line)
 *
 * LLM logs are saved to {session_id}_llm.jsonl
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, appendFileSync } from 'fs';
import { dirname, join } from 'path';
import type { Message, SessionMetadata } from './types.js';
import type { Logger } from './types.js';

export interface Session {
  id: string;
  agentId: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  metadata: SessionMetadata;
}

export interface SessionStorage {
  loadSession(sessionId: string): Session | null;
  saveSession(session: Session): void;
  listSessions(): { id: string; metadata: SessionMetadata; updatedAt: number }[];
  deleteSession(sessionId: string): void;
  logLlmRequest(sessionId: string, request: Record<string, unknown>): void;
  logLlmResponse(sessionId: string, response: Record<string, unknown>): void;
}

export interface SessionStorageOptions {
  agentId: string;
  rootDir: string;
  logger?: Logger;
}

export function createSessionStorage(options: SessionStorageOptions): SessionStorage {
  const { agentId, rootDir, logger } = options;
  const sessionsDir = `${rootDir}/agents/${agentId}/sessions`;

  // Ensure directory exists
  if (!existsSync(sessionsDir)) {
    mkdirSync(sessionsDir, { recursive: true });
  }

  function getSessionPath(sessionId: string): string {
    return `${sessionsDir}/${sessionId}.jsonl`;
  }

  function getLlmLogPath(sessionId: string): string {
    return `${sessionsDir}/${sessionId}_llm.jsonl`;
  }

  return {
    loadSession(sessionId: string): Session | null {
      const path = getSessionPath(sessionId);
      if (!existsSync(path)) {
        return null;
      }

      try {
        const content = readFileSync(path, 'utf-8');
        const lines = content.split('\n').filter(line => line.trim());

        if (lines.length === 0) {
          return null;
        }

        // First line is metadata
        const metadata = JSON.parse(lines[0]) as { createdAt: number; updatedAt: number; messageCount: number; fileRegistry: Record<string, string> };

        // Remaining lines are messages
        const messages: Message[] = [];
        for (let i = 1; i < lines.length; i++) {
          try {
            const msg = JSON.parse(lines[i]) as Message;
            messages.push(msg);
          } catch (e) {
            logger?.warn(`Failed to parse message line ${i} in session ${sessionId}`);
          }
        }

        const session: Session = {
          id: sessionId,
          agentId,
          createdAt: metadata.createdAt,
          updatedAt: metadata.updatedAt,
          messages,
          metadata: {
            messageCount: metadata.messageCount ?? messages.length,
            fileRegistry: metadata.fileRegistry ?? {},
          },
        };

        logger?.debug(`Loaded session ${sessionId} with ${messages.length} messages`);
        return session;
      } catch (error) {
        logger?.error(`Failed to load session ${sessionId}:`, error);
        return null;
      }
    },

    saveSession(session: Session): void {
      const path = getSessionPath(session.id);
      const dir = dirname(path);

      if (!existsSync(dir)) {
        mkdirSync(dir, { recursive: true });
      }

      try {
        // Build metadata line
        const metadata = {
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          messageCount: session.messages.length,
          fileRegistry: session.metadata.fileRegistry,
        };

        // Build lines: metadata + messages
        const lines: string[] = [
          JSON.stringify(metadata),
          ...session.messages.map(msg => JSON.stringify(msg)),
        ];

        writeFileSync(path, lines.join('\n') + '\n', 'utf-8');

        logger?.debug(`Saved session ${session.id} with ${session.messages.length} messages to JSONL`);
      } catch (error) {
        logger?.error(`Failed to save session ${session.id}:`, error);
        throw error;
      }
    },

    listSessions(): { id: string; metadata: SessionMetadata; updatedAt: number }[] {
      if (!existsSync(sessionsDir)) {
        return [];
      }

      const sessions: { id: string; metadata: SessionMetadata; updatedAt: number }[] = [];

      try {
        const files = readdirSync(sessionsDir);
        for (const file of files) {
          if (file.endsWith('.jsonl') && !file.endsWith('_llm.jsonl')) {
            const sessionId = file.slice(0, -6); // Remove .jsonl
            const session = this.loadSession(sessionId);
            if (session) {
              sessions.push({
                id: session.id,
                metadata: session.metadata,
                updatedAt: session.updatedAt,
              });
            }
          }
        }
      } catch (error) {
        logger?.error('Failed to list sessions:', error);
      }

      // Sort by updatedAt desc
      return sessions.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    deleteSession(sessionId: string): void {
      const path = getSessionPath(sessionId);
      if (existsSync(path)) {
        try {
          unlinkSync(path);
          logger?.info(`Deleted session ${sessionId}`);
        } catch (error) {
          logger?.error(`Failed to delete session ${sessionId}:`, error);
        }
      }

      // Also delete LLM log if exists
      const llmPath = getLlmLogPath(sessionId);
      if (existsSync(llmPath)) {
        try {
          unlinkSync(llmPath);
          logger?.debug(`Deleted LLM log for ${sessionId}`);
        } catch (error) {
          logger?.warn(`Failed to delete LLM log for ${sessionId}:`, error);
        }
      }
    },

    logLlmRequest(sessionId: string, request: Record<string, unknown>): void {
      const logFile = getLlmLogPath(sessionId);
      const logEntry = {
        type: 'request',
        timestamp: Date.now(),
        data: request,
      };

      try {
        appendFileSync(logFile, JSON.stringify(logEntry) + '\n', 'utf-8');
        logger?.debug(`Logged LLM request for session ${sessionId}`);
      } catch (error) {
        logger?.error(`Failed to log LLM request for session ${sessionId}:`, error);
      }
    },

    logLlmResponse(sessionId: string, response: Record<string, unknown>): void {
      const logFile = getLlmLogPath(sessionId);
      const logEntry = {
        type: 'response',
        timestamp: Date.now(),
        data: response,
      };

      try {
        appendFileSync(logFile, JSON.stringify(logEntry) + '\n', 'utf-8');
        logger?.debug(`Logged LLM response for session ${sessionId}`);
      } catch (error) {
        logger?.error(`Failed to log LLM response for session ${sessionId}:`, error);
      }
    },
  };
}
