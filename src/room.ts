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
import type { Logger } from './types.js';
import { createLogger } from './utils/logger.js';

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
  // Track active message streams: messageId -> senderId
  private activeStreams: Map<string, string> = new Map();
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
        status: 'paused',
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
   * Save metadata to file with formatted timestamps
   */
  private saveMetadata(): void {
    const metadataToSave = {
      ...this.metadata,
      createdAt: formatTimestamp(this.metadata.createdAt),
      updatedAt: formatTimestamp(this.metadata.updatedAt),
      participants: this.metadata.participants.map(p => ({
        ...p,
        joinedAt: formatTimestamp(p.joinedAt),
      })),
    };
    writeFileSync(this.metaPath, JSON.stringify(metadataToSave, null, 2), 'utf-8');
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

    // Remove agent if it's an agent and pause its session
    const agent = this.agents.get(id);
    if (agent) {
      agent.pauseSession(this.roomId);
      this.agents.delete(id);
      this.logger.info(`Removed agent '${id}' from room and paused session`);
    }

    this.logger.info(`Removed participant '${id}' from room`);
  }

  /**
   * Register an agent to this room
   */
  registerAgent(agent: RoomAgent): void {
    this.agents.set(agent.agentId, agent);

    // Store room reference in agent for streaming access
    (agent as any).room = this;

    // Add as participant if not already
    this.addParticipant(agent.agentId, 'agent', agent.name);

    // Resume agent's session in this room
    agent.resumeSession(this.roomId);

    this.logger.info(`Registered agent '${agent.agentId}' to room and resumed session`);
  }

  /**
   * Start a new message stream from an agent
   * Returns the messageId for this stream
   */
  startMessageStream(senderId: string): string {
    const messageId = this.generateMessageId();
    const agent = this.agents.get(senderId);
    const senderName = agent?.name || senderId;

    // Track this active stream
    this.activeStreams.set(messageId, senderId);

    // Broadcast stream start event (optional, for UI to prepare)
    this.broadcastEvent({
      type: 'stream_start',
      messageId,
      senderId,
      senderName,
    });

    this.logger.debug(`Started message stream ${messageId} from ${senderId}`);

    return messageId;
  }

  /**
   * Broadcast a delta in real-time
   */
  broadcastDelta(messageId: string, text: string): void {
    const senderId = this.activeStreams.get(messageId);
    if (!senderId) {
      this.logger.warn(`broadcastDelta called for unknown messageId: ${messageId}`);
      return;
    }

    const agent = this.agents.get(senderId);
    const senderName = agent?.name || senderId;

    this.broadcastEvent({
      type: 'content_delta',
      messageId,
      senderId,
      senderName,
      delta: text,
    });
  }

  /**
   * Complete a message stream and save the full message
   * Notifies other agents so they can see the message and decide whether to reply
   */
  completeMessageStream(messageId: string, fullContent: string, senderId: string): void {
    // Remove from active streams
    this.activeStreams.delete(messageId);

    const agent = this.agents.get(senderId);
    const senderName = agent?.name || senderId;

    // Create and save the complete message
    const message: RoomMessage = {
      id: messageId,
      roomId: this.roomId,
      senderId,
      senderName,
      senderType: 'agent',
      content: fullContent,
      createdAt: Date.now(),
    };

    // Use postMessage to save and notify other agents
    // Other agents will receive this message and decide whether to reply
    this.postMessage(message);

    // Broadcast stream completion
    this.broadcastEvent({
      type: 'message_stop',
      messageId,
    });

    this.logger.info(`Completed message stream ${messageId} from agent '${senderId}'`);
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
    const messageToSave = {
      ...message,
      createdAt: formatTimestamp(message.createdAt),
    };
    const line = JSON.stringify(messageToSave) + '\n';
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
    for (const [agentId, agent] of this.agents) {
      try {
        agent.pauseSession(this.roomId);
        this.logger.info(`Room paused, agent '${agentId}' session paused`);
      } catch (error) {
        this.logger.error(`Failed to pause session for agent '${agentId}':`, error);
      }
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

    // Resume all agents' sessions in this room
    for (const [agentId, agent] of this.agents) {
      try {
        agent.resumeSession(this.roomId);
        this.logger.info(`Room resumed, agent '${agentId}' session resumed`);
      } catch (error) {
        this.logger.error(`Failed to resume session for agent '${agentId}':`, error);
      }
    }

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
