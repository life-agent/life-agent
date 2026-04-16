/**
 * Session - Manages a conversation session
 */

import { QueryEngine } from './query-engine.js';
import type { SessionStorage } from './session-storage.js';
import type { Message, SSEEvent, SessionMetadata, Logger } from './types.js';
import { createLogger, serializeError } from './utils/logger.js';

export interface SessionOptions {
  id: string;
  agentId: string;
  queryEngine: QueryEngine;
  sessionStorage?: SessionStorage;
  initialMessages?: Message[];
  metadata?: SessionMetadata;
  logger?: Logger;
}

export class Session {
  id: string;
  agentId: string;
  queryEngine: QueryEngine;
  sessionStorage?: SessionStorage;
  messages: Message[];
  metadata: SessionMetadata;
  logger: Logger;
  fileRegistry: Map<string, string> = new Map();

  constructor(options: SessionOptions) {
    this.id = options.id;
    this.agentId = options.agentId;
    this.queryEngine = options.queryEngine;
    this.sessionStorage = options.sessionStorage;
    this.messages = options.initialMessages || [];
    this.metadata = options.metadata || {
      messageCount: 0,
      fileRegistry: {},
    };
    this.logger = options.logger || createLogger(`Session:${this.id}`);

    // Restore file registry from metadata
    if (this.metadata.fileRegistry) {
      for (const [key, value] of Object.entries(this.metadata.fileRegistry)) {
        this.fileRegistry.set(key, value);
      }
    }
  }

  /**
   * Process user input and generate SSE event stream
   */
  async *stream(
    userInput: string,
    agentDataDir: string
  ): AsyncGenerator<SSEEvent, void, unknown> {
    this.logger.info(`Processing input: ${userInput.slice(0, 50)}...`);

    const streamEvent = async (_event: SSEEvent) => {
      // Events are yielded directly
    };

    // Store original message count for rollback on error
    const originalCount = this.messages.length;

    try {
      // Process through QueryEngine
      let eventCount = 0;
      for await (const event of this.queryEngine.submit(
        this.messages,
        userInput,
        this.id,
        agentDataDir,
        streamEvent
      )) {
        yield event;
        eventCount++;

        // Save session after each message completion
        if (event.type === 'message_stop') {
          // Add timestamp to the last message
          if (this.messages.length > 0) {
            const lastMessage = this.messages[this.messages.length - 1];
            if (lastMessage && !lastMessage.timestamp) {
              lastMessage.timestamp = Date.now();
            }
          }
          this.metadata.messageCount = this.messages.length;
          this.metadata.fileRegistry = Object.fromEntries(this.fileRegistry);
          this.save();
        }
      }

      this.logger.info(`Stream completed with ${eventCount} events`);
    } catch (error) {
      this.logger.error('Stream error:', serializeError(error));

      // Rollback on error
      this.messages = this.messages.slice(0, originalCount);

      const errorEvent: SSEEvent = {
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
      yield errorEvent;
    }
  }

  /**
   * Save session to storage
   */
  save(): void {
    if (!this.sessionStorage) return;

    this.sessionStorage.saveSession({
      id: this.id,
      agentId: this.agentId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: this.messages,
      metadata: this.metadata,
    });
  }

  /**
   * Get file path by ID
   */
  getFilePath(fileId: string): string | undefined {
    return this.fileRegistry.get(fileId);
  }

  /**
   * Register a file
   */
  registerFile(fileId: string, filePath: string): void {
    this.fileRegistry.set(fileId, filePath);
    this.metadata.fileRegistry = Object.fromEntries(this.fileRegistry);
  }
}
