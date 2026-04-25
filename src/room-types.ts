/**
 * Room Types - Type definitions for Room system
 */

import type { SSEEvent } from './types.js';

/**
 * Room message type
 */
export interface RoomMessage {
  /** Global unique message ID */
  id: string;
  /** Room ID (session ID) */
  roomId: string;
  /** Sender ID (agentId for agents, userId for users) */
  senderId: string;
  /** Sender display name/nickname */
  senderName: string;
  /** Sender type */
  senderType: 'user' | 'agent' | 'system';
  /** Message content */
  content: string;
  /** Creation timestamp */
  createdAt: number;
  /** Optional: reply to which message */
  parentId?: string;
}

/**
 * Room-specific SSE event types
 */
export interface RoomMessageEvent {
  type: 'message';
  message: RoomMessage;
}

export interface RoomHeartbeatEvent {
  type: 'heartbeat';
  timestamp: number;
}

/**
 * Combined SSE event for Room
 */
export type RoomSSEEvent = SSEEvent | RoomMessageEvent | RoomHeartbeatEvent;

/**
 * Room metadata
 */
export interface RoomMetadata {
  /** Room ID */
  id: string;
  /** Room name/title */
  title?: string;
  /** Creation timestamp */
  createdAt: number;
  /** Last update timestamp */
  updatedAt: number;
  /** Participants */
  participants: RoomParticipant[];
  /** Message count */
  messageCount: number;
  /** Room status */
  status: 'active' | 'paused';
}

/**
 * Room participant
 */
export interface RoomParticipant {
  /** Participant ID */
  id: string;
  /** Participant display name */
  name: string;
  /** Participant type */
  type: 'user' | 'agent';
  /** Join time */
  joinedAt: number;
}

/**
 * SSE connection for broadcasting
 */
export interface SSEConnection {
  /** Connection ID */
  id: string;
  /** User ID */
  userId: string;
  /** Write event to connection */
  write: (data: string) => void;
  /** Check if connection is alive */
  isAlive: () => boolean;
}

/**
 * Room configuration
 */
export interface RoomConfig {
  /** Room ID */
  roomId: string;
  /** Root directory for data storage */
  rootDir: string;
  /** Logger instance */
  logger?: Logger;
}

import type { Logger } from './types.js';

/**
 * Agent interface for Room interaction
 * Agent now implements passive methods called by Room scheduler
 */
export interface RoomAgent {
  /** Agent ID */
  agentId: string;
  /** Agent display name/nickname */
  name: string;
  /** Called when new message arrives */
  listen: (message: RoomMessage, sessionId: string, participants?: RoomParticipant[]) => void;
  /** Pause a session in this room */
  pauseSession: (sessionId: string) => void;
  /** Resume a session in this room */
  resumeSession: (sessionId: string) => void;
  /** Get count of pending messages waiting to be processed */
  getPendingMessageCount: (sessionId: string) => number;
  /** Process session messages (called by Room scheduler) */
  processSession: (sessionId: string) => Promise<void>;
}
