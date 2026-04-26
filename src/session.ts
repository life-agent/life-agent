/**
 * Session - Manages a conversation session
 */

import { QueryEngine } from './query-engine.js';
import type { SessionStorage } from './session-storage.js';
import type { Message, SSEEvent, SessionMetadata, Logger, CompactBoundaryMessage } from './types.js';
import type { RoomParticipant } from './room-types.js';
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
  private lastSavedIndex: number = -1; // Track which messages have been saved
  groupChatContext?: { participants: RoomParticipant[]; myName: string; roomId?: string };
  private paused: boolean = false; // Session pause state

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

    // Set lastSavedIndex based on initial messages
    if (options.initialMessages && options.initialMessages.length > 0) {
      this.lastSavedIndex = options.initialMessages.length - 1;
    }

    // If session storage exists and no initial messages, create the session file
    if (this.sessionStorage && this.messages.length === 0) {
      this.initializeSession();
    }
  }

  /**
   * Initialize session file with metadata
   */
  private initializeSession(): void {
    if (!this.sessionStorage) return;

    // This will create the file with metadata
    this.sessionStorage.saveSession({
      id: this.id,
      agentId: this.agentId,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      metadata: this.metadata,
    });

    this.lastSavedIndex = -1;
  }

  /**
   * Process user input and generate SSE event stream
   */
  async *stream(
    userInput: string,
    agentDataDir: string,
    chatContext?: string
  ): AsyncGenerator<SSEEvent, void, unknown> {
    this.logger.info(`Processing input: ${userInput.slice(0, 50)}...`);

    const streamEvent = async (_event: SSEEvent) => {
      // Events are yielded directly
    };

    // For group chat, use a temporary messages array to avoid accumulating history
    // Group chat context is passed via system prompt (chatContext), not via messages array
    const isGroupChat = !!chatContext;
    const messagesForLLM = isGroupChat ? [] : this.messages;

    // Store original message count for rollback on error (only for non-group chat)
    const originalCount = isGroupChat ? 0 : this.messages.length;

    try {
      // Process through QueryEngine
      let eventCount = 0;
      for await (const event of this.queryEngine.submit(
        messagesForLLM,
        userInput,
        this.id,
        agentDataDir,
        streamEvent,
        () => this.resetSaveIndex(), // Callback when compaction happens
        this.groupChatContext, // Pass group chat context
        chatContext // Pass chat context for group chat messages
      )) {
        yield event;
        eventCount++;

        // Save session after each message completion
        if (event.type === 'message_stop') {
          // For group chat, don't accumulate messages in this.messages
          // The conversation history is already in messages.jsonl via chatContext
          if (!isGroupChat && messagesForLLM.length > 0) {
            // Add timestamp to the last message
            const lastMessage = messagesForLLM[messagesForLLM.length - 1];
            if (lastMessage && !lastMessage.timestamp) {
              lastMessage.timestamp = Date.now();
            }
            // Sync back to this.messages (for non-group chat)
            if (messagesForLLM !== this.messages) {
              this.messages = [...messagesForLLM];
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

      // Rollback on error (only for non-group chat)
      if (!isGroupChat) {
        this.messages = this.messages.slice(0, originalCount);
      }

      const errorEvent: SSEEvent = {
        type: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
      yield errorEvent;
    }
  }

  /**
   * Reset lastSavedIndex - called when messages array is replaced (e.g., after compaction)
   */
  resetSaveIndex(): void {
    this.lastSavedIndex = -1;
    this.logger.info(`Reset lastSavedIndex to -1 (compaction detected)`);
  }

  /**
   * Save session to storage (append-only new messages)
   */
  save(): void {
    this.logger.info(`Save called: messages.length=${this.messages.length}, lastSavedIndex=${this.lastSavedIndex}`);

    if (!this.sessionStorage) {
      this.logger.warn('No sessionStorage, skipping save');
      return;
    }

    // Handle the case where lastSavedIndex is stale (e.g., after compaction)
    if (this.lastSavedIndex >= this.messages.length) {
      this.logger.warn(`lastSavedIndex (${this.lastSavedIndex}) >= messages.length (${this.messages.length}), checking for compact`);

      // Check if this is a compact scenario by looking at messages[0]
      const isCompact = this.messages.length > 0 &&
        this.messages[0].role === 'user' &&
        'type' in this.messages[0] &&
        (this.messages[0] as CompactBoundaryMessage).type === 'compact_boundary';

      if (isCompact) {
        // For compact, only append boundary and summary
        const boundary = this.messages[0];
        const summary = this.messages[1];

        if (boundary && summary) {
          this.sessionStorage.appendMessages(this.id, [boundary, summary]);
          this.logger.info(`Appended compact boundary and summary after stale index detection`);
        }

        this.lastSavedIndex = this.messages.length - 1;
      } else {
        // Not a compact, but index is stale - save all messages
        this.sessionStorage.appendMessages(this.id, this.messages);
        this.lastSavedIndex = this.messages.length - 1;
      }

      this.metadata.messageCount = this.messages.length;
      this.metadata.fileRegistry = Object.fromEntries(this.fileRegistry);
      return;
    }

    // Find new messages that haven't been saved yet
    const newMessages = this.messages.slice(this.lastSavedIndex + 1);
    this.logger.info(`New messages to save: ${newMessages.length}`);

    if (newMessages.length === 0) {
      this.logger.debug('No new messages to save');
      return;
    }

    try {
      // Check if this is a compact scenario:
      // If first new message is a compact_boundary, we only append boundary + summary
      // The preserved messages are already in the file
      const isCompact = newMessages[0].role === 'user' &&
        'type' in newMessages[0] &&
        (newMessages[0] as CompactBoundaryMessage).type === 'compact_boundary';

      this.logger.info(`isCompact: ${isCompact}, first new message role: ${newMessages[0]?.role}, type: ${(newMessages[0] as CompactBoundaryMessage)?.type}`);

      if (isCompact) {
        // For compact, only append boundary and summary
        // The preserved messages (after summary) are already in the file
        const boundary = newMessages[0];
        const summary = newMessages[1];

        if (boundary && summary) {
          this.sessionStorage.appendMessages(this.id, [boundary, summary]);
          this.logger.info(`Appended compact boundary and summary`);
        }

        // Update tracking - all messages in the array are now "saved"
        // because the preserved ones were already in the file
        this.lastSavedIndex = this.messages.length - 1;
      } else {
        // Normal case: append all new messages
        this.sessionStorage.appendMessages(this.id, newMessages);
        this.lastSavedIndex = this.messages.length - 1;
      }

      this.metadata.messageCount = this.messages.length;
      this.metadata.fileRegistry = Object.fromEntries(this.fileRegistry);

      this.logger.debug(`Saved messages (total: ${this.messages.length})`);
    } catch (error) {
      this.logger.error('Failed to save session:', serializeError(error));
    }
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

  /**
   * Set session pause state
   */
  setPaused(paused: boolean): void {
    this.paused = paused;
    this.logger.debug(`Session ${this.id} ${paused ? 'paused' : 'resumed'}`);
  }

  /**
   * Check if session is paused
   */
  isPaused(): boolean {
    return this.paused;
  }
}
