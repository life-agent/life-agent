/**
 * Room - Manages a conversation room
 * Phase 2: Multi-user, multi-agent chat room
 */

import { existsSync, mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'fs';
import { join } from 'path';
import type {
  RoomMessage,
  RoomMetadata,
  RoomParticipant,
  SSEConnection,
  RoomConfig,
  RoomAgent,
} from './room-types.js';
import type { SSEEvent, Logger } from './types.js';
import { createLogger } from './utils/logger.js';

/**
 * Room class - manages room lifecycle, message storage, and broadcasting
 */
export class Room {
  roomId: string;
  rootDir: string;
  roomDir: string;
  historyPath: string;
  metaPath: string;
  metadata!: RoomMetadata;
  agents: Map<string, RoomAgent> = new Map();
  connections: Map<string, SSEConnection> = new Map();
  logger: Logger;

  constructor(config: RoomConfig) {
    this.roomId = config.roomId;
    this.rootDir = config.rootDir;
    this.roomDir = join(this.rootDir, 'rooms', this.roomId);
    this.historyPath = join(this.roomDir, 'history.jsonl');
    this.metaPath = join(this.roomDir, 'meta.json');
    this.logger = config.logger || createLogger(`Room:${this.roomId}`);

    // Initialize room directory and files
    this.initialize();
  }

  /**
   * Initialize room directory and files
   */
  private initialize(): void {
    // Create room directory
    if (!existsSync(this.roomDir)) {
      mkdirSync(this.roomDir, { recursive: true });
    }

    // Create space directory for shared files
    const spaceDir = join(this.roomDir, 'space');
    if (!existsSync(spaceDir)) {
      mkdirSync(spaceDir, { recursive: true });
    }

    // Initialize metadata if not exists
    if (!existsSync(this.metaPath)) {
      this.metadata = {
        id: this.roomId,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        participants: [],
        messageCount: 0,
        status: 'active',
      };
      this.saveMetadata();
    } else {
      this.loadMetadata();
    }

    // Initialize history file if not exists
    if (!existsSync(this.historyPath)) {
      writeFileSync(this.historyPath, '', 'utf-8');
    }

    this.logger.info(`Room '${this.roomId}' initialized`);
  }

  /**
   * Save metadata to file
   */
  private saveMetadata(): void {
    writeFileSync(this.metaPath, JSON.stringify(this.metadata, null, 2), 'utf-8');
  }

  /**
   * Load metadata from file
   */
  private loadMetadata(): void {
    try {
      const content = readFileSync(this.metaPath, 'utf-8');
      this.metadata = JSON.parse(content);
    } catch (error) {
      this.logger.error('Failed to load metadata:', error);
      throw error;
    }
  }

  /**
   * Add a participant (user or agent)
   */
  addParticipant(id: string, type: 'user' | 'agent', name?: string): void {
    // Check if already exists
    const exists = this.metadata.participants.some((p) => p.id === id);
    if (exists) {
      this.logger.warn(`Participant ${id} already in room`);
      return;
    }

    const participant: RoomParticipant = {
      id,
      name: name || id,
      type,
      joinedAt: Date.now(),
    };

    this.metadata.participants.push(participant);
    this.metadata.updatedAt = Date.now();
    this.saveMetadata();

    this.logger.info(`Added ${type} '${id}' to room`);
  }

  /**
   * Remove a participant
   */
  removeParticipant(id: string): void {
    const index = this.metadata.participants.findIndex((p) => p.id === id);
    if (index === -1) {
      this.logger.warn(`Participant ${id} not found in room`);
      return;
    }

    this.metadata.participants.splice(index, 1);
    this.metadata.updatedAt = Date.now();
    this.saveMetadata();

    // Remove agent if it's an agent
    if (this.agents.has(id)) {
      this.agents.delete(id);
      this.logger.info(`Removed agent '${id}' from room`);
    }

    this.logger.info(`Removed participant '${id}' from room`);
  }

  /**
   * Register an agent to this room
   */
  registerAgent(agent: RoomAgent): void {
    this.agents.set(agent.agentId, agent);

    // Set up speak callback for the agent
    agent.speak = (sessionId: string, events: SSEEvent[], senderId: string) => {
      this.handleAgentSpeak(sessionId, events, senderId);
    };

    // Add as participant if not already
    this.addParticipant(agent.agentId, 'agent', agent.name);

    this.logger.info(`Registered agent '${agent.agentId}' to room`);
  }

  /**
   * Handle agent speak callback
   */
  private handleAgentSpeak(sessionId: string, events: SSEEvent[], senderId: string): void {
    // sessionId is the roomId
    if (sessionId !== this.roomId) {
      this.logger.warn(`Agent speak to wrong room: ${sessionId}`);
      return;
    }

    // Pre-generate messageId for the entire streaming process
    const messageId = this.generateMessageId();
    const agent = this.agents.get(senderId);
    const senderName = agent?.name || senderId;

    // Collect full content
    let content = '';

    for (const event of events) {
      if (event.type === 'content_block_delta' && event.delta?.text) {
        // Broadcast each delta in real-time
        this.broadcastEvent({
          type: 'content_delta',
          messageId,
          senderId,
          senderName,
          delta: event.delta.text,
        });
        content += event.delta.text;
      }
    }

    if (!content) {
      this.logger.debug('Agent speak with no text content');
      return;
    }

    // Save and broadcast the complete message
    const message: RoomMessage = {
      id: messageId,
      roomId: this.roomId,
      senderId,
      senderName,
      senderType: 'agent',
      content,
      createdAt: Date.now(),
    };
    this.postMessage(message);

    // Broadcast stream completion
    this.broadcastEvent({
      type: 'message_stop',
      messageId,
    });
  }

  /**
   * Subscribe a user connection for SSE
   */
  subscribeConnection(connection: SSEConnection): void {
    this.connections.set(connection.id, connection);
    this.logger.info(`Connection '${connection.id}' subscribed to room`);
  }

  /**
   * Unsubscribe a user connection
   */
  unsubscribeConnection(connectionId: string): void {
    this.connections.delete(connectionId);
    this.logger.info(`Connection '${connectionId}' unsubscribed from room`);
  }

  /**
   * Post a message to the room
   */
  postMessage(message: RoomMessage): void {
    // Validate message
    if (message.roomId !== this.roomId) {
      this.logger.error(`Message roomId mismatch: ${message.roomId} vs ${this.roomId}`);
      return;
    }

    // 1. Write to room history
    this.appendToHistory(message);

    // 2. Broadcast to online users
    this.broadcastToUsers(message);

    // 3. Notify agents
    this.notifyAgents(message);

    // 4. Update metadata
    this.metadata.messageCount++;
    this.metadata.updatedAt = Date.now();
    this.saveMetadata();

    this.logger.info(`Posted message ${message.id} from ${message.senderType} '${message.senderId}'`);
  }

  /**
   * Append message to history file
   */
  private appendToHistory(message: RoomMessage): void {
    const line = JSON.stringify(message) + '\n';
    appendFileSync(this.historyPath, line, 'utf-8');
  }

  /**
   * Broadcast message to all online user connections
   */
  private broadcastToUsers(message: RoomMessage): void {
    const data = `data: ${JSON.stringify({ type: 'message', message })}\n\n`;

    for (const [id, conn] of this.connections) {
      if (conn.isAlive()) {
        try {
          conn.write(data);
        } catch (error) {
          this.logger.warn(`Failed to write to connection ${id}:`, error);
          this.connections.delete(id);
        }
      } else {
        this.connections.delete(id);
      }
    }
  }

  /**
   * Notify all agents about new message
   */
  private notifyAgents(message: RoomMessage): void {
    // Build participant list for context
    const participants = this.metadata.participants.map(p => {
      const agent = this.agents.get(p.id);
      return {
        id: p.id,
        name: agent?.name || p.id,
        type: p.type,
        joinedAt: p.joinedAt,
      };
    });

    for (const [agentId, agent] of this.agents) {
      try {
        // Skip the sender if it's an agent (don't notify self)
        if (message.senderType === 'agent' && message.senderId === agentId) {
          continue;
        }

        // Call agent's listen method with participants context
        // sessionId = roomId
        agent.listen(message, this.roomId, participants);
      } catch (error) {
        this.logger.error(`Failed to notify agent ${agentId}:`, error);
      }
    }
  }

  /**
   * Get messages after a specific message ID
   */
  getMessagesAfter(messageId?: string): RoomMessage[] {
    const content = readFileSync(this.historyPath, 'utf-8');
    const lines = content.split('\n').filter((line) => line.trim());

    const messages: RoomMessage[] = [];
    let found = !messageId; // If no messageId, return all

    for (const line of lines) {
      try {
        const msg = JSON.parse(line) as RoomMessage;
        if (found) {
          messages.push(msg);
        } else if (msg.id === messageId) {
          found = true;
        }
      } catch (error) {
        this.logger.error('Failed to parse message:', error);
      }
    }

    return messages;
  }

  /**
   * Get all messages
   */
  getAllMessages(): RoomMessage[] {
    return this.getMessagesAfter();
  }

  /**
   * Pause the room
   */
  pause(): void {
    this.metadata.status = 'paused';
    this.metadata.updatedAt = Date.now();
    this.saveMetadata();

    // Pause all agents' sessions in this room
    for (const [agentId] of this.agents) {
      // Agent will handle paused state in its session meta.json
      this.logger.info(`Room paused, agent '${agentId}' should pause session`);
    }

    this.logger.info(`Room '${this.roomId}' paused`);
  }

  /**
   * Resume the room
   */
  resume(): void {
    this.metadata.status = 'active';
    this.metadata.updatedAt = Date.now();
    this.saveMetadata();

    this.logger.info(`Room '${this.roomId}' resumed`);
  }

  /**
   * Broadcast a raw event to all online user connections
   */
  private broadcastEvent(event: { type: string; [key: string]: unknown }): void {
    const data = `data: ${JSON.stringify(event)}\n\n`;

    for (const [id, conn] of this.connections) {
      if (conn.isAlive()) {
        try {
          conn.write(data);
        } catch (error) {
          this.logger.warn(`Failed to write to connection ${id}:`, error);
          this.connections.delete(id);
        }
      } else {
        this.connections.delete(id);
      }
    }
  }

  /**
   * Generate a unique message ID
   */
  private generateMessageId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }

  /**
   * Get room status
   */
  getStatus(): 'active' | 'paused' {
    return this.metadata.status;
  }

  /**
   * Get participant list
   */
  getParticipants(): RoomParticipant[] {
    return [...this.metadata.participants];
  }
}
