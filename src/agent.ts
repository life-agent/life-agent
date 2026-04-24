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
 * Session state for Phase 2
 */
interface SessionState {
  status: 'active' | 'paused';
  lastProcessedAt: number;
  lastMessageAt: number;
  /** Last processed room message ID from messages.jsonl */
  lastProcessedMessageId?: string;
}

/**
 * Session heartbeat handler
 */
interface SessionHeartbeat {
  sessionId: string;
  intervalId?: ReturnType<typeof setInterval>;
  state: SessionState;
  /** Timestamp (ms) for the next scheduled heartbeat. Undefined while processing. */
  nextHeartbeatAt?: number;
}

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

  /**
   * Session heartbeats - each session has its own loop
   */
  private sessionHeartbeats: Map<string, SessionHeartbeat> = new Map();

  /**
   * Heartbeat check interval in milliseconds (default: 3 seconds)
   */
  private heartbeatInterval: number = 3000;

  /**
   * Heartbeat cooldown period after processing (default: 30 seconds, randomized)
   */
  private heartbeatCooldown: number = 30000;

  /**
   * Random offset range for heartbeat cooldown (0-30 seconds)
   * This prevents multiple agents from triggering simultaneously
   */
  private heartbeatRandomOffset: number = 30000;

  /**
   * Max idle time before proactive check (default: 5 minutes)
   */
  private maxIdleTime: number = 5 * 60 * 1000;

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
    // Skip messages from self (avoid echo) - do NOT persist self messages
    if (message.senderType === 'agent' && message.senderId === this.agentId) {
      this.logger.debug(`Ignoring message from self ${message.senderId} in session ${sessionId}`);
      return;
    }

    this.logger.info(`Received message in session ${sessionId} from ${message.senderType} '${message.senderId}': ${message.content.slice(0, 50)}...`);

    // Get or create session
    const session = this.getSession(sessionId);

    // Set group chat context if participants provided
    if (participants && participants.length > 0) {
      session.groupChatContext = { participants, myName: this.name, roomId: sessionId };
    }

    // Persist ALL room messages to disk (append-only, never deleted)
    // This creates a complete, auditable history of the conversation
    this.sessionStorage.appendRoomMessage(sessionId, {
      id: message.id,
      senderType: message.senderType,
      senderId: message.senderId,
      senderName: message.senderName,
      content: message.content,
      createdAt: message.createdAt,
    });
    this.logger.info(`Persisted room message ${message.id} to session ${sessionId}`);

    // For user messages: accelerate heartbeat so we respond quickly
    if (message.senderType === 'user') {
      this.accelerateHeartbeat(sessionId);
    }

    // Initialize or update heartbeat for this session
    this.initializeSessionHeartbeat(sessionId);
    this.updateSessionState(sessionId, { lastMessageAt: message.createdAt });
  }

  /**
   * Decide whether this agent should process a message
   * - User messages: always process (they are commands/instructions)
   * - Agent messages: process only if mentioned by name
   */
  /**
   * Initialize heartbeat loop for a session
   *
   * Uses a short polling interval (3s) to check whether the cooldown period
   * (30s) has elapsed.  This guarantees that processing time never counts
   * toward the cooldown and that a heartbeat can never be re-entered while
   * another tick is still running.
   */
  private initializeSessionHeartbeat(sessionId: string): void {
    if (this.sessionHeartbeats.has(sessionId)) {
      return; // Already initialized
    }

    // Load or create session state
    const state = this.loadSessionState(sessionId);

    // Create heartbeat handler – schedule first heartbeat immediately
    const heartbeat: SessionHeartbeat = {
      sessionId,
      state,
      nextHeartbeatAt: Date.now(),
    };

    // Start polling loop (lightweight – just a timestamp check)
    heartbeat.intervalId = setInterval(() => {
      const now = Date.now();
      const hb = this.sessionHeartbeats.get(sessionId);
      if (!hb || hb.nextHeartbeatAt === undefined) {
        return; // Still processing or already stopped
      }
      if (now < hb.nextHeartbeatAt) {
        return; // Cooldown not elapsed yet
      }

      // Lock: clear the target so concurrent polls are ignored
      hb.nextHeartbeatAt = undefined;

      // Run the heavy work – awaited so only one tick is ever active
      this.heartbeatTick(sessionId)
        .catch((err) => {
          this.logger.error(`Heartbeat tick failed for session ${sessionId}:`, err);
        })
        .finally(() => {
          const currentHb = this.sessionHeartbeats.get(sessionId);
          if (currentHb) {
            // Schedule next heartbeat: now + randomized cooldown (processing time is NOT included)
            currentHb.nextHeartbeatAt = Date.now() + this.getRandomizedCooldown();
          }
        });
    }, this.heartbeatInterval);

    this.sessionHeartbeats.set(sessionId, heartbeat);
    this.logger.info(`Started heartbeat for session ${sessionId}`);
  }

  /**
   * Get randomized heartbeat cooldown time
   * Base cooldown + random offset to prevent agents from triggering simultaneously
   */
  private getRandomizedCooldown(): number {
    const randomOffset = Math.floor(Math.random() * this.heartbeatRandomOffset);
    return this.heartbeatCooldown + randomOffset;
  }

  /**
   * Accelerate heartbeat for a session (called when user message arrives).
   * Sets next heartbeat to 3 seconds from now so we respond quickly.
   */
  private accelerateHeartbeat(sessionId: string): void {
    const heartbeat = this.sessionHeartbeats.get(sessionId);
    if (!heartbeat) return;

    // Only accelerate if we are not currently processing (nextHeartbeatAt is defined)
    if (heartbeat.nextHeartbeatAt !== undefined) {
      const accelerated = Date.now() + this.heartbeatInterval; // 3 seconds
      // Only move forward (don't delay if already sooner)
      if (accelerated < heartbeat.nextHeartbeatAt) {
        heartbeat.nextHeartbeatAt = accelerated;
        this.logger.info(`Accelerated heartbeat for session ${sessionId} to ${this.heartbeatInterval}ms`);
      }
    }
  }

  /**
   * Load session state from meta.json
   */
  private loadSessionState(sessionId: string): SessionState {
    const sessionDir = join(this.dataDir, 'sessions', sessionId);
    const metaPath = join(sessionDir, 'meta.json');

    if (existsSync(metaPath)) {
      try {
        const content = readFileSync(metaPath, 'utf-8');
        const meta = JSON.parse(content);
        return {
          status: meta.status || 'active',
          lastProcessedAt: meta.lastProcessedAt || 0,
          lastMessageAt: meta.lastMessageAt || 0,
          lastProcessedMessageId: meta.lastProcessedMessageId,
        };
      } catch (error) {
        this.logger.error(`Failed to load session state for ${sessionId}:`, error);
      }
    }

    // Default state
    return {
      status: 'active',
      lastProcessedAt: 0,
      lastMessageAt: 0,
    };
  }

  /**
   * Save session state to meta.json
   */
  private saveSessionState(sessionId: string, state: SessionState): void {
    const sessionDir = join(this.dataDir, 'sessions', sessionId);

    // Ensure directory exists
    if (!existsSync(sessionDir)) {
      mkdirSync(sessionDir, { recursive: true });
    }

    const metaPath = join(sessionDir, 'meta.json');
    writeFileSync(metaPath, JSON.stringify(state, null, 2), 'utf-8');
  }

  /**
   * Update session state
   */
  private updateSessionState(sessionId: string, updates: Partial<SessionState>): void {
    const heartbeat = this.sessionHeartbeats.get(sessionId);
    if (!heartbeat) return;

    heartbeat.state = { ...heartbeat.state, ...updates };
    this.saveSessionState(sessionId, heartbeat.state);
  }

  /**
   * Heartbeat tick - called every interval
   */
  private async heartbeatTick(sessionId: string): Promise<void> {
    const heartbeat = this.sessionHeartbeats.get(sessionId);
    if (!heartbeat) return;

    const { state } = heartbeat;

    // Check if paused
    if (state.status === 'paused') {
      this.logger.debug(`Session ${sessionId} is paused, skipping`);
      return;
    }

    // Check trigger conditions:
    // 1. Has pending room messages not yet processed - always process
    // 2. Idle time exceeded AND proactive speaking enabled
    const pendingMessages = this.sessionStorage.getPendingRoomMessages(sessionId, state.lastProcessedMessageId);
    const hasPendingInputs = pendingMessages.length > 0;
    const now = Date.now();
    const idleTimeExceeded = now - state.lastProcessedAt > this.maxIdleTime;

    if (!hasPendingInputs) {
      if (!idleTimeExceeded) {
        return; // No pending inputs and idle time not exceeded
      }
      // Idle time exceeded - check if should proactively speak
      if (!this.shouldProactivelySpeak(sessionId)) {
        this.logger.debug(`Session ${sessionId} idle but proactive speaking disabled`);
        // Update lastProcessedAt to prevent repeated idle checks
        this.updateSessionState(sessionId, { lastProcessedAt: now });
        return;
      }
    }

    this.logger.info(`Processing session ${sessionId} (pendingInputs: ${hasPendingInputs}, proactive: ${!hasPendingInputs && idleTimeExceeded})`);

    // Process the session
    const processed = await this.processSession(sessionId);

    // Update last processed time
    if (processed) {
      this.updateSessionState(sessionId, { lastProcessedAt: now });
    }
  }

  /**
   * Process session messages - called by heartbeat loop (Phase 2)
   * @returns true if processed messages, false otherwise
   */
  private async processSession(sessionId: string): Promise<boolean> {
    const session = this.getSession(sessionId);

    // Get pending room messages from persistent storage
    const heartbeat = this.sessionHeartbeats.get(sessionId);
    const pendingMessages = this.sessionStorage.getPendingRoomMessages(
      sessionId,
      heartbeat?.state.lastProcessedMessageId
    );

    if (pendingMessages.length === 0) {
      this.logger.info(`No pending messages in session ${sessionId}, skipping`);
      return false;
    }

    // Prepare input for QueryEngine - include sender info so LLM knows who said what
    // Format: [User|user_xxx] for user messages, [AgentName|agentId] for agent messages
    const userInput = pendingMessages.map((p) => {
      const senderLabel = p.senderType === 'user' ? '用户' : p.senderName;
      return `[${senderLabel}|${p.senderId}]\n${p.content}`;
    }).join('\n\n---\n\n');

    this.logger.info(`Calling QueryEngine for session ${sessionId}...`);

    try {
      // Get room reference for streaming (set by Room.registerAgent)
      const room = (this as any).room as {
        startMessageStream: (senderId: string) => string;
        broadcastDelta: (messageId: string, text: string) => void;
        completeMessageStream: (messageId: string, fullContent: string, senderId: string) => void;
      } | undefined;

      if (!room) {
        this.logger.warn(`No room reference for agent ${this.agentId}, falling back to silent mode`);
        // Still consume the stream but don't broadcast
        for await (const _event of session.stream(userInput, this.dataDir)) {
          // consume but don't store
        }
        return true;
      }

      // Start a new message stream
      const messageId = room.startMessageStream(this.agentId);
      const contentParts: string[] = [];

      // Stream events from QueryEngine - broadcast in real-time
      for await (const event of session.stream(userInput, this.dataDir)) {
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
        this.logger.info(`Agent spoke in session ${sessionId} with ${contentParts.length} deltas`);
      } else {
        this.logger.info(`Agent remained silent in session ${sessionId}`);
      }

      // Mark room messages as processed
      const lastMessageId = pendingMessages[pendingMessages.length - 1].id;
      this.updateSessionState(sessionId, { lastProcessedMessageId: lastMessageId });
    } catch (error) {
      this.logger.error(`Failed to process session ${sessionId}:`, error);
      // Do NOT update lastProcessedMessageId on error so messages will be retried
    }

    return true;
  }

  /**
   * Check if Agent should proactively speak
   * This will be enhanced with self-awareness logic in the future
   */
  private shouldProactivelySpeak(_sessionId: string): boolean {
    // For now, always return false to keep it simple
    // In the future, this will check self-awareness conditions
    return false;
  }

  /**
   * Pause a session
   */
  pauseSession(sessionId: string): void {
    this.updateSessionState(sessionId, { status: 'paused' });
    this.logger.info(`Session ${sessionId} paused`);
  }

  /**
   * Resume a session
   */
  resumeSession(sessionId: string): void {
    this.updateSessionState(sessionId, { status: 'active' });
    this.logger.info(`Session ${sessionId} resumed`);
  }

  /**
   * Stop heartbeat for a session
   */
  stopSessionHeartbeat(sessionId: string): void {
    const heartbeat = this.sessionHeartbeats.get(sessionId);
    if (heartbeat?.intervalId) {
      clearInterval(heartbeat.intervalId);
      this.sessionHeartbeats.delete(sessionId);
      this.logger.info(`Stopped heartbeat for session ${sessionId}`);
    }
  }
}
