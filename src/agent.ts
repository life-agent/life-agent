/**
 * Agent - Main entry point
 */

import { QueryEngine } from './query-engine.js';
import { Session } from './session.js';
import { createSessionStorage, type SessionStorage } from './session-storage.js';
import { getDefaultTools, buildTool } from './tools/index.js';
import type { Tool, AgentConfig, Logger } from './types.js';
import { createFileLogger } from './utils/logger.js';
import { getAgentDataDir, getLifeAgentRootDir } from './utils/paths.js';
import { createServer, registerAgentRoutes, type AgentServer } from './server.js';
import type { FastifyInstance } from 'fastify';
import { MemoryManager } from './memory.js';
import { SessionMemoryManager } from './session-memory.js';
import type { RoomMessage, RoomAgent, RoomParticipant } from './room-types.js';
import type { Room } from './room.js';
import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'fs';
import { join } from 'path';
import { MCPClientManager } from './mcp/manager.js';

export { buildTool };
export { getDefaultTools };
export type { Tool, AgentConfig };
export { MemoryManager };
export { SessionMemoryManager };
export { registerAgentRoutes };

/**
 * Agent - Main entry point for Phase 2
 * Implements RoomAgent interface for Room interaction
 */
export class Agent implements RoomAgent {
  agentId: string;
  name: string;
  apiKey: string;
  baseUrl?: string;
  model: string;
  port?: number;
  host: string;
  basePath: string;
  rootDir: string;
  dataDir: string;
  tools: Tool[];
  queryEngine: QueryEngine;
  sessionStorage: SessionStorage;
  sessions: Map<string, Session> = new Map();
  logger: Logger;
  server?: AgentServer;
  private enableWebUI: boolean;
  memoryManager?: MemoryManager;
  private mcpManager?: MCPClientManager;

  constructor(config: AgentConfig) {
    this.agentId = config.agentId;
    this.name = config.name || config.agentId;
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl;
    this.model = config.model || 'claude-sonnet-4-6';
    this.port = config.port;
    this.host = config.host || '0.0.0.0';
    this.basePath = config.basePath?.replace(/^\/+|\/+$/g, '') || '';
    this.rootDir = config.rootDir || getLifeAgentRootDir();
    this.dataDir = getAgentDataDir(config.agentId);
    this.enableWebUI = config.enableWebUI !== false;

    // Create logger with file output
    const logFilePath = `${this.rootDir}/agents/${this.agentId}/agent.log`;
    this.logger = createFileLogger({
      name: `Agent:${this.agentId}`,
      logFilePath,
    });

    // Combine default and custom tools, deduplicate by name
    const defaultTools = getDefaultTools();
    const defaultToolNames = new Set(defaultTools.map((t) => t.name));
    const customTools = (config.tools || []).filter((t) => !defaultToolNames.has(t.name));
    this.tools = [...defaultTools, ...customTools];

    // Initialize MCP support (async, fire-and-forget)
    this.mcpManager = new MCPClientManager({ rootDir: this.rootDir });
    this.mcpManager.initialize().then(() => {
      const mcpTools = this.mcpManager!.getTools();
      if (mcpTools.length > 0) {
        this.tools.push(...mcpTools);
        this.logger.info(`MCP loaded ${mcpTools.length} tool(s): ${mcpTools.map((t) => t.name).join(', ')}`);
      }

      // Wire MCP instructions into QueryEngine so LLM knows how to use MCP tools
      const mcpInstructions = this.mcpManager!.getInstructions();
      if (mcpInstructions.size > 0) {
        this.queryEngine.setMcpInstructions(mcpInstructions);
      }
    }).catch((error) => {
      this.logger.error('MCP initialization failed:', error);
    });

    // Initialize session storage
    this.sessionStorage = createSessionStorage({
      agentId: this.agentId,
      rootDir: this.rootDir,
      logger: this.logger,
    });

    // Initialize memory manager (for API access)
    if (config.enableAutoMemory !== false) {
      this.memoryManager = new MemoryManager({
        rootDir: this.rootDir,
        agentId: this.agentId,
        agentName: this.name,
        logger: this.logger,
      });
    }

    // Initialize identity.md from initialIdentity (only if file doesn't exist)
    if (config.initialIdentity) {
      const identityPath = join(this.dataDir, 'identity.md');
      if (!existsSync(identityPath)) {
        try {
          writeFileSync(identityPath, config.initialIdentity, 'utf-8');
          this.logger.info(`Initialized identity.md for agent ${this.agentId}`);
        } catch (e) {
          this.logger.error('Failed to initialize identity.md:', e);
        }
      }
    }

    // Initialize QueryEngine with memory and compact support
    this.queryEngine = new QueryEngine({
      apiKey: this.apiKey,
      model: this.model,
      baseUrl: this.baseUrl,
      tools: this.tools,
      systemPrompt: config.systemPrompt,
      maxTurns: config.maxTurns || 50,
      maxTokens: config.maxTokens,
      logger: this.logger,
      enableAutoMemory: config.enableAutoMemory,
      enableAutoCompact: config.enableAutoCompact,
      contextWindow: config.contextWindow,
      compactThresholdPct: config.compactThresholdPct,
      rootDir: this.rootDir,
      sessionStorage: this.sessionStorage,
      agentId: this.agentId,
      agentName: this.name,
    });

    this.logger.info(`Agent '${this.name}' initialized`);
    this.logger.info(`  - Agent ID: ${this.agentId}`);
    this.logger.info(`  - Data directory: ${this.dataDir}`);
    this.logger.info(`  - Model: ${this.model}`);
    this.logger.info(`  - Base URL: ${this.baseUrl || 'default'}`);
    this.logger.info(`  - Max tokens: ${config.maxTokens || 8192}`);
    this.logger.info(`  - Tools: ${this.tools.map((t) => t.name).join(', ')}`);
    this.logger.info(`  - Auto memory: ${config.enableAutoMemory !== false ? 'enabled' : 'disabled'}`);
    this.logger.info(`  - Auto compact: ${config.enableAutoCompact !== false ? 'enabled' : 'disabled'}`);

    // Auto-start server only if port is explicitly provided and autoStart is not false
    if (this.port && config.autoStart !== false) {
      this.start();
    } else if (!this.port) {
      this.logger.info('  - Server: not started (no port configured, use mount() to register to external server)');
    }
  }

  /**
   * Mount agent routes to an existing Fastify instance
   * This allows multiple agents to share the same port with different base paths
   */
  mount(app: FastifyInstance, mountBasePath?: string): void {
    const basePath = mountBasePath || this.basePath || this.agentId;
    this.logger.info(`Mounting agent to external server at base path: ${basePath}`);

    registerAgentRoutes(app, {
      agent: this,
      basePath,
      enableWebUI: this.enableWebUI,
      logger: this.logger,
    });

    this.logger.info(`Agent '${this.name}' mounted at: /${basePath}/`);
  }

  /**
   * Start HTTP server
   */
  start(): void {
    if (this.server) {
      this.logger.warn('Server already started');
      return;
    }

    if (!this.port) {
      this.logger.error('Cannot start server: no port configured');
      return;
    }

    this.server = createServer({
      agent: this,
      port: this.port,
      host: this.host,
      enableWebUI: this.enableWebUI,
      basePath: this.basePath,
      logger: this.logger,
    });

    const basePathPrefix = this.basePath ? `/${this.basePath}` : '';
    this.logger.info(`WebUI: http://${this.host}:${this.port}${basePathPrefix}/`);
    this.logger.info(`API: http://${this.host}:${this.port}${basePathPrefix}/api`);
  }

  /**
   * Stop HTTP server and disconnect MCP
   */
  stop(): void {
    if (this.server) {
      this.server.stop();
      this.server = undefined;
      this.logger.info('Server stopped');
    }

    // Disconnect MCP servers
    if (this.mcpManager) {
      this.mcpManager.disconnectAll().catch((error) => {
        this.logger.error('MCP disconnect failed:', error);
      });
    }
  }

  /**
   * Get or create a session
   */
  getSession(sessionId: string): Session {
    // Check cache
    if (this.sessions.has(sessionId)) {
      return this.sessions.get(sessionId)!;
    }

    // Try to load from storage
    const stored = this.sessionStorage.loadSession(sessionId);
    if (stored) {
      const session = new Session({
        id: sessionId,
        agentId: this.agentId,
        queryEngine: this.queryEngine,
        sessionStorage: this.sessionStorage,
        initialMessages: stored.messages,
        metadata: stored.metadata,
        logger: this.logger,
      });
      this.sessions.set(sessionId, session);
      return session;
    }

    // Create new session
    const session = new Session({
      id: sessionId,
      agentId: this.agentId,
      queryEngine: this.queryEngine,
      sessionStorage: this.sessionStorage,
      logger: this.logger,
    });
    this.sessions.set(sessionId, session);

    // Initialize session memory for new sessions
    const sessionMemoryManager = this.queryEngine.getSessionMemoryManager();
    if (sessionMemoryManager) {
      sessionMemoryManager.initializeSessionMemory(sessionId).catch((error) => {
        this.logger.error('Failed to initialize session memory:', error);
      });
    }

    return session;
  }

  /**
   * List all sessions
   */
  listSessions(): { id: string; messageCount: number; updatedAt: number }[] {
    return this.sessionStorage.listSessions().map((s) => ({
      id: s.id,
      messageCount: s.metadata.messageCount,
      updatedAt: s.updatedAt,
    }));
  }

  /**
   * Save a memory
   */
  saveMemory(
    name: string,
    content: string,
    memType: string = 'feedback',
    description?: string
  ): string {
    if (!this.memoryManager) {
      throw new Error('Memory manager is not enabled');
    }
    const path = this.memoryManager.saveMemory(name, content, memType, description);
    this.logger.info(`Saved memory: ${name} -> ${path}`);
    return path;
  }

  /**
   * List all memories
   */
  listMemories(): { name: string; file: string; description: string }[] {
    if (!this.memoryManager) {
      return [];
    }
    return this.memoryManager.listMemories();
  }

  /**
   * Get a memory's content
   */
  getMemory(name: string): string | null {
    if (!this.memoryManager) {
      return null;
    }
    return this.memoryManager.getMemoryContent(name);
  }

  /**
   * Delete a memory
   */
  deleteMemory(name: string): boolean {
    if (!this.memoryManager) {
      return false;
    }
    const result = this.memoryManager.deleteMemory(name);
    if (result) {
      this.logger.info(`Deleted memory: ${name}`);
    }
    return result;
  }

  /**
   * Listen - called by Room when new message arrives (Phase 2)
   * @param message Room message
   * @param sessionId Session ID (same as roomId)
   * @param participants List of participants in the room (for group chat context)
   */
  listen(message: RoomMessage, sessionId: string, participants?: RoomParticipant[]): void {
    const isSelfMessage = message.senderType === 'agent' && message.senderId === this.agentId;

    // Get or create session
    const session = this.getSession(sessionId);

    // Set group chat context if participants provided
    if (participants && participants.length > 0) {
      session.groupChatContext = { participants, myName: this.name, roomId: sessionId };
    }

    // Persist ALL room messages to disk (append-only, never deleted)
    // This creates a complete, auditable history of the conversation
    // INCLUDING self messages - so agent can see what they said before
    this.sessionStorage.appendRoomMessage(sessionId, {
      id: message.id,
      senderType: message.senderType,
      senderId: message.senderId,
      senderName: message.senderName,
      content: message.content,
      createdAt: message.createdAt,
    });

    if (isSelfMessage) {
      // For self messages: only persist to history, don't log or process further
      this.logger.debug(`Persisted self message ${message.id} to session ${sessionId}`);
      return;
    }

    this.logger.info(`Received message in session ${sessionId} from ${message.senderType} '${message.senderId}': ${message.content.slice(0, 50)}...`);

    // Log to room perspective
    const rooms = (this as any).rooms as Map<string, Room> | undefined;
    const room = rooms?.get(sessionId);
    if (room) {
      room.logAgentMessageReceived(this.agentId, message.id, message.senderType, message.senderId);
    }

    this.logger.info(`Persisted room message ${message.id} to session ${sessionId}`);

    // Note: Room scheduler will decide when to call processSession()
    // No need to trigger heartbeat here - Room handles scheduling
  }


  /**
   * Get count of pending messages waiting to be processed (called by Room scheduler)
   */
  getPendingMessageCount(sessionId: string): number {
    const sessionDir = join(this.dataDir, 'sessions', sessionId);
    const metaPath = join(sessionDir, 'meta.json');
    let lastProcessedMessageId: string | undefined;

    if (existsSync(metaPath)) {
      try {
        const content = readFileSync(metaPath, 'utf-8');
        const meta = JSON.parse(content);
        lastProcessedMessageId = meta.lastProcessedMessageId;
      } catch {
        // Ignore errors
      }
    }

    const pendingMessages = this.sessionStorage.getPendingRoomMessages(sessionId, lastProcessedMessageId);
    return pendingMessages.length;
  }

  /**
   * Process session messages - called by Room scheduler (Phase 2)
   */
  async processSession(sessionId: string): Promise<void> {
    const session = this.getSession(sessionId);

    // Check if session is paused
    if (session.isPaused()) {
      this.logger.debug(`Session ${sessionId} is paused, skipping`);
      return;
    }

    // Get room reference for file locking
    const rooms = (this as any).rooms as Map<string, Room> | undefined;
    const room = rooms?.get(sessionId);

    // Try to acquire file lock before processing
    if (room) {
      const lockAcquired = room.acquireLock(this.agentId);
      room.logLockAttempt(this.agentId, lockAcquired, lockAcquired ? undefined : 'Lock held by another agent');
      if (!lockAcquired) {
        this.logger.info(`Could not acquire lock for session ${sessionId}, another agent is processing. Skipping.`);
        return;
      }
      this.logger.info(`Acquired lock for session ${sessionId}`);
    }

    try {
      // Load session state from meta.json
      const sessionDir = join(this.dataDir, 'sessions', sessionId);
      const metaPath = join(sessionDir, 'meta.json');
      let lastProcessedMessageId: string | undefined;

      if (existsSync(metaPath)) {
        try {
          const content = readFileSync(metaPath, 'utf-8');
          const meta = JSON.parse(content);
          lastProcessedMessageId = meta.lastProcessedMessageId;
        } catch (error) {
          this.logger.error(`Failed to load session state for ${sessionId}:`, error);
        }
      }

      // Get pending room messages from persistent storage
      const pendingMessages = this.sessionStorage.getPendingRoomMessages(
        sessionId,
        lastProcessedMessageId
      );

      if (pendingMessages.length === 0) {
        this.logger.info(`No pending messages in session ${sessionId}, skipping`);
        if (room) {
          room.logProcessingDecision(this.agentId, 'SKIP', 'No pending messages');
        }
        return;
      }

      // Log processing decision
      if (room) {
        room.logProcessingDecision(this.agentId, 'PROCESS', `${pendingMessages.length} pending messages`);
      }

      // Prepare input for QueryEngine
      // Group chat messages go to system prompt, not user message
      // Include self messages but mark them so agent knows they already spoke
      // Also filter out messages that contain accumulated context (polluted old messages)
      const chatContext = pendingMessages
        .filter((p) => {
          // Skip messages that contain accumulated context markers (polluted from old bugs)
          // These messages have "---" separators or "**观察**" sections
          if (p.content.includes('\n\n---\n\n')) return false;
          if (p.content.includes('**观察**')) return false;
          // Skip if content is excessively long (>5000 chars) - likely accumulated
          if (p.content.length > 5000) return false;
          return true;
        })
        .map((p) => {
          const isSelf = p.senderType === 'agent' && p.senderId === this.agentId;
          const senderLabel = p.senderType === 'user' ? '甲方' : (isSelf ? `${p.senderName}(你)` : p.senderName);
          return `[${senderLabel}|${p.senderId}]\n${p.content}`;
        })
        .join('\n\n---\n\n');

      this.logger.info(`Calling QueryEngine for session ${sessionId}...`);

      try {
        if (!room) {
          this.logger.warn(`No room reference for agent ${this.agentId} in session ${sessionId}, falling back to silent mode`);
          for await (const _event of session.stream('', this.dataDir, chatContext)) {
            // consume but don't store
          }
          return;
        }

        // Start a new message stream
        const messageId = room.startMessageStream(this.agentId);
        room.logStreamStart(this.agentId, messageId);
        const contentParts: string[] = [];

        // Stream events from QueryEngine - broadcast in real-time
        // Pass empty userInput (not used in group chat), pass chatContext in groupChatContext
        for await (const event of session.stream('', this.dataDir, chatContext)) {
          if (event.type === 'content_block_delta' && event.delta?.text) {
            const text = event.delta.text;
            // Broadcast immediately for true streaming effect
            room.broadcastDelta(messageId, text);
            contentParts.push(text);
          }
        }

        // Complete the stream with full content
        const fullContent = contentParts.join('');
        if (fullContent) {
          room.completeMessageStream(messageId, fullContent, this.agentId);
          room.logStreamComplete(this.agentId, messageId, fullContent.length);
          this.logger.info(`Agent spoke in session ${sessionId} with ${contentParts.length} deltas`);
          room.logAgentSpeech(this.agentId, messageId, fullContent.length, contentParts.length);
        } else {
          this.logger.info(`Agent remained silent in session ${sessionId}`);
          room.logAgentSilence(this.agentId, 'No content generated');
        }

        // Mark room messages as processed - save state to meta.json
        const lastMessageId = pendingMessages[pendingMessages.length - 1].id;
        if (!existsSync(sessionDir)) {
          mkdirSync(sessionDir, { recursive: true });
        }
        const state = {
          lastProcessedMessageId: lastMessageId,
          lastProcessedAt: Date.now(),
        };
        writeFileSync(metaPath, JSON.stringify(state, null, 2), 'utf-8');
      } catch (error) {
        this.logger.error(`Failed to process session ${sessionId}:`, error);
      }
    } finally {
      // Always release the lock
      if (room) {
        room.releaseLock(this.agentId);
        room.logLockRelease(this.agentId);
        this.logger.info(`Released lock for session ${sessionId}`);
      }
    }
  }

  /**
   * Pause a session
   */
  pauseSession(sessionId: string): void {
    const session = this.getSession(sessionId);
    if (session) {
      session.setPaused(true);
      this.logger.info(`Session ${sessionId} paused`);
    }
  }

  /**
   * Resume a session
   */
  resumeSession(sessionId: string): void {
    const session = this.getSession(sessionId);
    if (session) {
      session.setPaused(false);
      this.logger.info(`Session ${sessionId} resumed`);
    }
  }
}
