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

export { buildTool };
export { getDefaultTools };
export type { Tool, AgentConfig };
export { MemoryManager };
export { SessionMemoryManager };
export { registerAgentRoutes };

export class Agent {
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

    // Combine default and custom tools
    const defaultTools = getDefaultTools();
    this.tools = [...defaultTools, ...(config.tools || [])];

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
        logger: this.logger,
      });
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
   * Stop HTTP server
   */
  stop(): void {
    if (this.server) {
      this.server.stop();
      this.server = undefined;
      this.logger.info('Server stopped');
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
}
