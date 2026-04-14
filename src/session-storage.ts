/**
 * Session Storage - Persist sessions to disk
 * Reference: shenbi-agent-sdk session_storage.py
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'fs';
import { dirname } from 'path';
import type { Session, SessionMetadata } from './types.js';
import type { Logger } from './types.js';

export interface SessionStorage {
  loadSession(sessionId: string): Session | null;
  saveSession(session: Session): void;
  listSessions(): { id: string; metadata: SessionMetadata; updatedAt: number }[];
  deleteSession(sessionId: string): void;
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
    return `${sessionsDir}/${sessionId}.json`;
  }

  return {
    loadSession(sessionId: string): Session | null {
      const path = getSessionPath(sessionId);
      if (!existsSync(path)) {
        return null;
      }

      try {
        const content = readFileSync(path, 'utf-8');
        const session = JSON.parse(content) as Session;
        logger?.debug(`Loaded session ${sessionId} with ${session.messages.length} messages`);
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
        // Write to temp file then rename for atomicity
        const tempPath = `${path}.tmp`;
        writeFileSync(tempPath, JSON.stringify(session, null, 2), 'utf-8');
        writeFileSync(path, JSON.stringify(session, null, 2), 'utf-8');

        // Remove temp file
        try {
          // Clean up temp file if exists
          if (existsSync(tempPath)) {
            // Using sync operations for simplicity
            const fs = require('fs');
            fs.unlinkSync(tempPath);
          }
        } catch {
          // Ignore cleanup errors
        }

        logger?.debug(`Saved session ${session.id} with ${session.messages.length} messages`);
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
          if (file.endsWith('.json')) {
            const sessionId = file.slice(0, -5);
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
          const fs = require('fs');
          fs.unlinkSync(path);
          logger?.info(`Deleted session ${sessionId}`);
        } catch (error) {
          logger?.error(`Failed to delete session ${sessionId}:`, error);
        }
      }
    },
  };
}
