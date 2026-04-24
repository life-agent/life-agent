/**
 * Session Storage - Persist sessions to disk (JSONL format)
 *
 * Format:
 * - sessions/{sessionId}/history.jsonl - Session messages
 * - sessions/{sessionId}/history_llm.jsonl - LLM request/response logs
 *
 * Directory structure (per design doc):
 * ~/.life/agents/{agentId}/sessions/{sessionId}/
 *   ├── history.jsonl
 *   └── history_llm.jsonl
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, appendFileSync, rmdirSync } from 'fs';
import type { Message, SessionMetadata } from './types.js';
import type { Logger } from './types.js';

/**
 * Format timestamp to human-readable string: yyyy-mm-dd HH:MM:ss.sss
 */
function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  const milliseconds = String(date.getMilliseconds()).padStart(3, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}.${milliseconds}`;
}

export interface Session {
  id: string;
  agentId: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  metadata: SessionMetadata;
}

export interface RoomMessageRecord {
  id: string;
  senderType: string;
  senderId: string;
  senderName: string;
  content: string;
  createdAt: number;
}

export interface SessionStorage {
  loadSession(sessionId: string): Session | null;
  saveSession(session: Session): void;
  appendMessage(sessionId: string, message: Message): void;
  appendMessages(sessionId: string, messages: Message[]): void;
  listSessions(): { id: string; metadata: SessionMetadata; updatedAt: number }[];
  deleteSession(sessionId: string): void;
  logLlmRequest(sessionId: string, request: Record<string, unknown>): void;
  logLlmResponse(sessionId: string, response: Record<string, unknown>): void;
  /** Append a raw room message to messages.jsonl (append-only, never deleted) */
  appendRoomMessage(sessionId: string, message: RoomMessageRecord): void;
  /** Get room messages after the given message ID (undefined = all). Safe fallback returns all if ID not found. */
  getPendingRoomMessages(sessionId: string, afterMessageId?: string): RoomMessageRecord[];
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

  function getSessionDir(sessionId: string): string {
    return `${sessionsDir}/${sessionId}`;
  }

  function getSessionPath(sessionId: string): string {
    return `${getSessionDir(sessionId)}/history.jsonl`;
  }

  function getLlmLogPath(sessionId: string): string {
    return `${getSessionDir(sessionId)}/history_llm.jsonl`;
  }

  function getRoomMessagesPath(sessionId: string): string {
    return `${getSessionDir(sessionId)}/messages.jsonl`;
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
        let lastBoundaryIndex = -1;

        for (let i = 1; i < lines.length; i++) {
          try {
            const msg = JSON.parse(lines[i]) as Message;

            // Check if this is a compact boundary message
            if (msg.role === 'user' && 'type' in msg && msg.type === 'compact_boundary') {
              lastBoundaryIndex = i;
            }

            messages.push(msg);
          } catch (e) {
            logger?.warn(`Failed to parse message line ${i} in session ${sessionId}`);
          }
        }

        // If there's a boundary, only keep messages from the last boundary onwards
        let filteredMessages = messages;
        if (lastBoundaryIndex >= 0) {
          // Find the position in messages array (accounting for skipped lines)
          let boundaryPosition = 0;
          for (let i = 0; i < messages.length; i++) {
            const msg = messages[i];
            if (msg.role === 'user' && 'type' in msg && msg.type === 'compact_boundary') {
              boundaryPosition = i;
            }
          }
          filteredMessages = messages.slice(boundaryPosition);
          logger?.debug(`Found compact boundary at position ${boundaryPosition}, filtering messages`);
        }

        const session: Session = {
          id: sessionId,
          agentId,
          createdAt: metadata.createdAt,
          updatedAt: metadata.updatedAt,
          messages: filteredMessages,
          metadata: {
            messageCount: metadata.messageCount ?? filteredMessages.length,
            fileRegistry: metadata.fileRegistry ?? {},
          },
        };

        logger?.debug(`Loaded session ${sessionId} with ${filteredMessages.length} messages (after filtering)`);
        return session;
      } catch (error) {
        logger?.error(`Failed to load session ${sessionId}:`, error);
        return null;
      }
    },

    saveSession(session: Session): void {
      const path = getSessionPath(session.id);
      const sessionDir = getSessionDir(session.id);

      // Ensure session directory exists
      if (!existsSync(sessionDir)) {
        mkdirSync(sessionDir, { recursive: true });
      }

      try {
        // For initial save: write metadata + all messages
        // For existing session: this should not be used for appending messages
        // Use appendMessage/appendMessages instead
        const metadata = {
          createdAt: formatTimestamp(session.createdAt),
          updatedAt: formatTimestamp(session.updatedAt),
          messageCount: session.messages.length,
          fileRegistry: session.metadata.fileRegistry,
        };

        // Build lines: metadata + messages (with formatted timestamps)
        const lines: string[] = [
          JSON.stringify(metadata),
          ...session.messages.map(msg => JSON.stringify({
            ...msg,
            timestamp: msg.timestamp ? formatTimestamp(msg.timestamp) : undefined,
          })),
        ];

        // Use append mode if file exists (for resume), otherwise create new
        const mode = existsSync(path) ? 'a' : 'w';
        if (mode === 'w') {
          writeFileSync(path, lines.join('\n') + '\n', 'utf-8');
        } else {
          // File exists, append only new messages
          // This handles the case where session is being resumed
          appendFileSync(path, lines.slice(1).join('\n') + '\n', 'utf-8');
        }

        logger?.debug(`Saved session ${session.id} with ${session.messages.length} messages to JSONL`);
      } catch (error) {
        logger?.error(`Failed to save session ${session.id}:`, error);
        throw error;
      }
    },

    appendMessage(sessionId: string, message: Message): void {
      const path = getSessionPath(sessionId);

      if (!existsSync(path)) {
        logger?.error(`Cannot append message: session ${sessionId} does not exist`);
        return;
      }

      try {
        const messageWithFormattedTime = {
          ...message,
          timestamp: message.timestamp ? formatTimestamp(message.timestamp) : undefined,
        };
        appendFileSync(path, JSON.stringify(messageWithFormattedTime) + '\n', 'utf-8');
        logger?.debug(`Appended message to session ${sessionId}`);
      } catch (error) {
        logger?.error(`Failed to append message to session ${sessionId}:`, error);
        throw error;
      }
    },

    appendMessages(sessionId: string, messages: Message[]): void {
      if (messages.length === 0) return;

      const path = getSessionPath(sessionId);

      if (!existsSync(path)) {
        logger?.error(`Cannot append messages: session ${sessionId} does not exist`);
        return;
      }

      try {
        const lines = messages.map(msg => JSON.stringify({
          ...msg,
          timestamp: msg.timestamp ? formatTimestamp(msg.timestamp) : undefined,
        }));
        appendFileSync(path, lines.join('\n') + '\n', 'utf-8');
        logger?.debug(`Appended ${messages.length} messages to session ${sessionId}`);
      } catch (error) {
        logger?.error(`Failed to append messages to session ${sessionId}:`, error);
        throw error;
      }
    },

    listSessions(): { id: string; metadata: SessionMetadata; updatedAt: number }[] {
      if (!existsSync(sessionsDir)) {
        return [];
      }

      const sessions: { id: string; metadata: SessionMetadata; updatedAt: number }[] = [];

      try {
        const entries = readdirSync(sessionsDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const sessionId = entry.name;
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
      const sessionDir = getSessionDir(sessionId);
      if (existsSync(sessionDir)) {
        try {
          // Delete history.jsonl
          const historyPath = getSessionPath(sessionId);
          if (existsSync(historyPath)) {
            unlinkSync(historyPath);
          }

          // Delete history_llm.jsonl
          const llmPath = getLlmLogPath(sessionId);
          if (existsSync(llmPath)) {
            unlinkSync(llmPath);
          }

          // Delete messages.jsonl (raw room messages)
          const roomMessagesPath = getRoomMessagesPath(sessionId);
          if (existsSync(roomMessagesPath)) {
            unlinkSync(roomMessagesPath);
          }

          // Delete session directory
          rmdirSync(sessionDir);

          logger?.info(`Deleted session ${sessionId}`);
        } catch (error) {
          logger?.error(`Failed to delete session ${sessionId}:`, error);
        }
      }
    },

    appendRoomMessage(sessionId: string, message: RoomMessageRecord): void {
      const sessionDir = getSessionDir(sessionId);
      if (!existsSync(sessionDir)) {
        mkdirSync(sessionDir, { recursive: true });
      }
      const path = getRoomMessagesPath(sessionId);
      try {
        const messageWithFormattedTime = {
          ...message,
          createdAt: formatTimestamp(message.createdAt),
        };
        appendFileSync(path, JSON.stringify(messageWithFormattedTime) + '\n', 'utf-8');
        logger?.debug(`Appended room message ${message.id} to session ${sessionId}`);
      } catch (error) {
        logger?.error(`Failed to append room message to session ${sessionId}:`, error);
        throw error;
      }
    },

    getPendingRoomMessages(sessionId: string, afterMessageId?: string): RoomMessageRecord[] {
      const path = getRoomMessagesPath(sessionId);
      if (!existsSync(path)) {
        return [];
      }

      try {
        const content = readFileSync(path, 'utf-8');
        const lines = content.split('\n').filter(line => line.trim());
        const allMessages: RoomMessageRecord[] = [];

        for (const line of lines) {
          try {
            allMessages.push(JSON.parse(line));
          } catch (e) {
            logger?.warn(`Failed to parse room message line in session ${sessionId}`);
          }
        }

        if (!afterMessageId) {
          return allMessages;
        }

        const idx = allMessages.findIndex(m => m.id === afterMessageId);
        if (idx === -1) {
          // afterMessageId not found, return all (safe fallback for recovery)
          return allMessages;
        }

        return allMessages.slice(idx + 1);
      } catch (error) {
        logger?.error(`Failed to load room messages for session ${sessionId}:`, error);
        return [];
      }
    },

    logLlmRequest(sessionId: string, request: Record<string, unknown>): void {
      const sessionDir = getSessionDir(sessionId);
      if (!existsSync(sessionDir)) {
        mkdirSync(sessionDir, { recursive: true });
      }

      const logFile = getLlmLogPath(sessionId);
      const logEntry = {
        type: 'request',
        timestamp: formatTimestamp(Date.now()),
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
      const sessionDir = getSessionDir(sessionId);
      if (!existsSync(sessionDir)) {
        mkdirSync(sessionDir, { recursive: true });
      }

      const logFile = getLlmLogPath(sessionId);
      const logEntry = {
        type: 'response',
        timestamp: formatTimestamp(Date.now()),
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
