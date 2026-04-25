/**
 * Room - Manages a conversation room
 * Phase 2: Multi-user, multi-agent chat room
 */

import { existsSync, mkdirSync, writeFileSync, appendFileSync, readFileSync, unlinkSync, renameSync } from 'fs';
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
  lockPath: string;
  roomLogPath: string;
  metadata!: RoomMetadata;
  agents: Map<string, RoomAgent> = new Map();
  connections: Map<string, SSEConnection> = new Map();
  // Track active message streams: messageId -> senderId
  private activeStreams: Map<string, string> = new Map();
  logger: Logger;
  // Lock expiration time in milliseconds (5 minutes)
  private readonly LOCK_EXPIRATION = 5 * 60 * 1000;

  // Room-level heartbeat scheduling
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private lastSpeaker: string | null = null;
  private readonly HEARTBEAT_INTERVAL = 3000; // 3 seconds polling
  private readonly SPEAKER_COOLDOWN = 30000; // 30 seconds minimum between same agent speaking
  private agentCooldowns: Map<string, number> = new Map(); // agentId -> nextAvailableAt

  constructor(config: RoomConfig) {
    this.roomId = config.roomId;
    this.rootDir = config.rootDir;
    this.roomDir = join(this.rootDir, 'rooms', this.roomId);
    this.historyPath = join(this.roomDir, 'history.jsonl');
    this.metaPath = join(this.roomDir, 'meta.json');
    this.lockPath = join(this.roomDir, '.lock');
    this.roomLogPath = join(this.roomDir, 'room.log');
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

    // Initialize room log file
    if (!existsSync(this.roomLogPath)) {
      writeFileSync(this.roomLogPath, '', 'utf-8');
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

    // Store room reference in agent for streaming access (support multi-room)
    if (!(agent as any).rooms) {
      (agent as any).rooms = new Map<string, Room>();
    }
    (agent as any).rooms.set(this.roomId, this);

    // Add as participant if not already
    this.addParticipant(agent.agentId, 'agent', agent.name);

    // Resume agent's session in this room
    agent.resumeSession(this.roomId);

    this.logger.info(`Registered agent '${agent.agentId}' to room and resumed session`);

    // Start room heartbeat if not already running
    this.startHeartbeat();
  }

  /**
   * Start room-level heartbeat for scheduling agent responses
   */
  private startHeartbeat(): void {
    if (this.heartbeatInterval) {
      return; // Already running
    }

    this.logger.info(`Starting room heartbeat for ${this.roomId}`);
    this.logRoomEvent('HEARTBEAT_STARTED', { interval: this.HEARTBEAT_INTERVAL });

    this.heartbeatInterval = setInterval(() => {
      this.scheduleNextSpeaker().catch((err) => {
        this.logger.error(`Error in heartbeat tick:`, err);
      });
    }, this.HEARTBEAT_INTERVAL);
  }

  /**
   * Stop room heartbeat
   */
  private stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
      this.logger.info(`Stopped room heartbeat for ${this.roomId}`);
      this.logRoomEvent('HEARTBEAT_STOPPED', {});
    }
  }

  /**
   * Schedule next speaker - Room-level decision making
   */
  private async scheduleNextSpeaker(): Promise<void> {
    // Skip if room is paused
    if (this.metadata.status === 'paused') {
      return;
    }

    const now = Date.now();

    // Find agents with pending messages who are not on cooldown
    const availableAgents: Array<{ id: string; agent: RoomAgent; pendingCount: number }> = [];

    for (const [agentId, agent] of this.agents) {
      // Check cooldown
      const cooldownUntil = this.agentCooldowns.get(agentId) || 0;
      if (now < cooldownUntil) {
        continue; // Agent is on cooldown
      }

      // Check if agent has pending messages
      const pendingCount = agent.getPendingMessageCount(this.roomId);
      if (pendingCount > 0) {
        availableAgents.push({ id: agentId, agent, pendingCount });
      }
    }

    if (availableAgents.length === 0) {
      return; // No available agents
    }

    // Selection strategy: round-robin from last speaker
    let selectedIndex = 0;
    if (this.lastSpeaker) {
      const lastIndex = availableAgents.findIndex(a => a.id === this.lastSpeaker);
      if (lastIndex !== -1) {
        selectedIndex = (lastIndex + 1) % availableAgents.length;
      }
    }

    const selected = availableAgents[selectedIndex];

    // Log scheduling decision
    this.logRoomEvent('SPEAKER_SCHEDULED', {
      agentId: selected.id,
      pendingCount: selected.pendingCount,
      availableAgents: availableAgents.map(a => a.id),
      strategy: 'round-robin',
    });

    // Update state
    this.lastSpeaker = selected.id;
    this.agentCooldowns.set(selected.id, now + this.SPEAKER_COOLDOWN);

    // Trigger agent processing
    try {
      await selected.agent.processSession(this.roomId);
    } catch (error) {
      this.logger.error(`Agent ${selected.id} failed to process session:`, error);
      this.logRoomEvent('SPEAKER_FAILED', { agentId: selected.id, error: String(error) });
    }
  }

  /**
   * Manually trigger a specific agent to process (for user message acceleration)
   */
  async accelerateAgent(agentId: string): Promise<void> {
    const agent = this.agents.get(agentId);
    if (!agent) {
      this.logger.warn(`Cannot accelerate: agent ${agentId} not found`);
      return;
    }

    // Remove cooldown for this agent
    this.agentCooldowns.delete(agentId);

    this.logRoomEvent('AGENT_ACCELERATED', { agentId });

    // Trigger immediate processing
    try {
      await agent.processSession(this.roomId);
    } catch (error) {
      this.logger.error(`Accelerated agent ${agentId} failed to process:`, error);
    }
  }

  /**
   * Generic room event logging
   */
  private logRoomEvent(event: string, data: Record<string, unknown>): void {
    const dataStr = Object.entries(data)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ');
    this.writeRoomLog('INFO', `Event: ${event} | ${dataStr}`);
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

    // Stop heartbeat scheduling
    this.stopHeartbeat();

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

    // Restart heartbeat scheduling
    this.startHeartbeat();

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

  /**
   * Acquire file lock for this room
   * @param agentId The agent attempting to acquire the lock
   * @returns true if lock acquired, false if already locked by another agent
   */
  acquireLock(agentId: string): boolean {
    try {
      // Check if lock exists and is still valid
      if (existsSync(this.lockPath)) {
        const lockContent = readFileSync(this.lockPath, 'utf-8');
        const lockInfo = JSON.parse(lockContent);
        const now = Date.now();

        // Check if lock has expired (5 minutes)
        if (now - lockInfo.timestamp < this.LOCK_EXPIRATION) {
          // Lock is still valid
          if (lockInfo.agentId === agentId) {
            // Same agent re-acquiring, update timestamp
            this.writeLock(agentId);
            this.logger.debug(`Agent '${agentId}' re-acquired lock for room ${this.roomId}`);
            return true;
          }
          this.logger.warn(`Room ${this.roomId} is locked by agent '${lockInfo.agentId}' since ${new Date(lockInfo.timestamp).toISOString()}`);
          return false;
        }
        // Lock expired, can be stolen
        this.logger.warn(`Lock for room ${this.roomId} expired (owned by '${lockInfo.agentId}'), stealing lock`);
      }

      // Acquire lock
      this.writeLock(agentId);
      this.logger.info(`Agent '${agentId}' acquired lock for room ${this.roomId}`);
      return true;
    } catch (error) {
      this.logger.error(`Failed to acquire lock for room ${this.roomId}:`, error);
      // On error, allow proceeding (fail open)
      return true;
    }
  }

  /**
   * Release file lock for this room
   * @param agentId The agent attempting to release the lock
   * @returns true if lock released, false if not owned by this agent
   */
  releaseLock(agentId: string): boolean {
    try {
      if (!existsSync(this.lockPath)) {
        this.logger.warn(`No lock to release for room ${this.roomId}`);
        return true;
      }

      const lockContent = readFileSync(this.lockPath, 'utf-8');
      const lockInfo = JSON.parse(lockContent);

      if (lockInfo.agentId !== agentId) {
        this.logger.warn(`Agent '${agentId}' cannot release lock owned by '${lockInfo.agentId}'`);
        return false;
      }

      // Use atomic rename for deletion safety
      unlinkSync(this.lockPath);
      this.logger.info(`Agent '${agentId}' released lock for room ${this.roomId}`);
      return true;
    } catch (error) {
      this.logger.error(`Failed to release lock for room ${this.roomId}:`, error);
      return false;
    }
  }

  /**
   * Check if room is currently locked
   */
  isLocked(): boolean {
    try {
      if (!existsSync(this.lockPath)) {
        return false;
      }

      const lockContent = readFileSync(this.lockPath, 'utf-8');
      const lockInfo = JSON.parse(lockContent);
      const now = Date.now();

      // Check if lock has expired
      return now - lockInfo.timestamp < this.LOCK_EXPIRATION;
    } catch (error) {
      return false;
    }
  }

  /**
   * Get current lock info
   */
  getLockInfo(): { agentId: string; timestamp: number; pid: number } | null {
    try {
      if (!existsSync(this.lockPath)) {
        return null;
      }

      const lockContent = readFileSync(this.lockPath, 'utf-8');
      const lockInfo = JSON.parse(lockContent);
      const now = Date.now();

      // Check if lock has expired
      if (now - lockInfo.timestamp >= this.LOCK_EXPIRATION) {
        return null;
      }

      return lockInfo;
    } catch (error) {
      return null;
    }
  }

  /**
   * Write lock file atomically
   */
  private writeLock(agentId: string): void {
    const lockInfo = {
      agentId,
      timestamp: Date.now(),
      pid: process.pid,
    };

    // Write to temp file then rename for atomicity
    const tempPath = `${this.lockPath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(lockInfo, null, 2), 'utf-8');
    renameSync(tempPath, this.lockPath);
  }

  /**
   * Room-level logging - records activities from Room's perspective
   * This provides a centralized view of all agent activities in this room
   */

  /**
   * Log agent message reception (感知消息)
   */
  logAgentMessageReceived(agentId: string, messageId: string, senderType: string, senderId: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] received message [${messageId}] from ${senderType} [${senderId}]`);
  }

  /**
   * Log lock acquisition attempt (尝试获取锁)
   */
  logLockAttempt(agentId: string, success: boolean, reason?: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    const status = success ? 'SUCCESS' : 'FAILED';
    const detail = reason ? ` - ${reason}` : '';
    this.writeRoomLog('INFO', `Lock acquisition [${status}] by Agent [${agentName}]${detail}`);
  }

  /**
   * Log processing decision (决策是否处理)
   */
  logProcessingDecision(agentId: string, decision: 'PROCESS' | 'SKIP' | 'SILENT', reason: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] decision: ${decision} - ${reason}`);
  }

  /**
   * Log agent speech (发言)
   */
  logAgentSpeech(agentId: string, messageId: string, contentLength: number, deltaCount: number): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] SPOKE: message [${messageId}], length ${contentLength} chars, ${deltaCount} deltas`);
  }

  /**
   * Log agent silence (沉默)
   */
  logAgentSilence(agentId: string, reason: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] SILENT: ${reason}`);
  }

  /**
   * Log lock release (释放锁)
   */
  logLockRelease(agentId: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Lock released by Agent [${agentName}]`);
  }

  /**
   * Log heartbeat scheduling (下次心跳时间)
   */
  logHeartbeatScheduled(agentId: string, nextHeartbeatAt: number, cooldownMs: number): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    const nextTime = formatTimestamp(nextHeartbeatAt);
    this.writeRoomLog('DEBUG', `Agent [${agentName}] next heartbeat scheduled at ${nextTime} (cooldown ${cooldownMs}ms)`);
  }

  /**
   * Log heartbeat tick (心跳触发)
   */
  logHeartbeatTick(agentId: string, hasPendingInputs: boolean, willProcess: boolean): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    const pendingInfo = hasPendingInputs ? 'has pending inputs' : 'no pending inputs';
    const action = willProcess ? 'will process' : 'will skip';
    this.writeRoomLog('DEBUG', `Agent [${agentName}] heartbeat tick: ${pendingInfo}, ${action}`);
  }

  /**
   * Log stream start/end
   */
  logStreamStart(agentId: string, messageId: string): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] started streaming message [${messageId}]`);
  }

  logStreamComplete(agentId: string, messageId: string, contentLength: number): void {
    const agent = this.agents.get(agentId);
    const agentName = agent?.name || agentId;
    this.writeRoomLog('INFO', `Agent [${agentName}] completed streaming message [${messageId}] (${contentLength} chars)`);
  }

  /**
   * Write to room log file (human-readable format)
   */
  private writeRoomLog(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', message: string): void {
    try {
      const timestamp = formatTimestamp(Date.now());
      const line = `[${timestamp}] [${level}] ${message}\n`;
      appendFileSync(this.roomLogPath, line, 'utf-8');
    } catch (error) {
      this.logger.error('Failed to write room log:', error);
    }
  }
}
