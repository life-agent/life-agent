/**
 * Room Manager - Manages multiple rooms
 */

import { existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { Room } from './room.js';
import type { RoomAgent } from './room-types.js';
import type { Logger } from './types.js';
import { createLogger } from './utils/logger.js';

export interface RoomManagerConfig {
  /** Root directory for data storage */
  rootDir: string;
  /** Logger instance */
  logger?: Logger;
}

/**
 * Room Manager - manages all rooms
 */
export class RoomManager {
  rootDir: string;
  rooms: Map<string, Room> = new Map();
  logger: Logger;
  roomsDir: string;

  constructor(config: RoomManagerConfig) {
    this.rootDir = config.rootDir;
    this.roomsDir = join(this.rootDir, 'rooms');
    this.logger = config.logger || createLogger('RoomManager');

    // Initialize rooms directory
    if (!existsSync(this.roomsDir)) {
      mkdirSync(this.roomsDir, { recursive: true });
    }

    this.logger.info('RoomManager initialized');
  }

  /**
   * Create or get a room
   */
  getOrCreateRoom(roomId: string): Room {
    if (this.rooms.has(roomId)) {
      return this.rooms.get(roomId)!;
    }

    const room = new Room({
      roomId,
      rootDir: this.rootDir,
      logger: this.logger,
    });

    this.rooms.set(roomId, room);
    this.logger.info(`Created room: ${roomId}`);

    return room;
  }

  /**
   * Get a room if exists
   */
  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  /**
   * Delete a room
   */
  deleteRoom(roomId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) {
      return false;
    }

    // Remove room from memory
    this.rooms.delete(roomId);
    this.logger.info(`Deleted room: ${roomId}`);

    // Note: Files are not deleted for data persistence
    // To implement: optionally delete room directory

    return true;
  }

  /**
   * Register an agent to a room
   */
  registerAgent(roomId: string, agent: RoomAgent): void {
    const room = this.getOrCreateRoom(roomId);
    room.registerAgent(agent);
  }

  /**
   * Remove an agent from a room
   */
  removeAgent(roomId: string, agentId: string): void {
    const room = this.getRoom(roomId);
    if (room) {
      room.removeParticipant(agentId);
    }
  }

  /**
   * Add a user participant to a room
   */
  addUserParticipant(roomId: string, userId: string): void {
    const room = this.getOrCreateRoom(roomId);
    room.addParticipant(userId, 'user');
  }

  /**
   * Remove a user participant from a room
   */
  removeUserParticipant(roomId: string, userId: string): void {
    const room = this.getRoom(roomId);
    if (room) {
      room.removeParticipant(userId);
    }
  }

  /**
   * Post a message to a room
   */
  postMessage(roomId: string, message: {
    id: string;
    senderId: string;
    senderName: string;
    senderType: 'user' | 'agent' | 'system';
    content: string;
    parentId?: string;
  }): void {
    const room = this.getOrCreateRoom(roomId);

    room.postMessage({
      ...message,
      roomId,
      createdAt: Date.now(),
    });
  }

  /**
   * Get all room IDs
   */
  listRooms(): string[] {
    return Array.from(this.rooms.keys());
  }

  /**
   * Get room info
   */
  getRoomInfo(roomId: string): {
    id: string;
    name: string;
    status: 'active' | 'paused';
    messageCount: number;
    participants: { id: string; type: 'user' | 'agent' }[];
  } | null {
    const room = this.getRoom(roomId);
    if (!room) {
      return null;
    }

    return {
      id: room.roomId,
      name: room.metadata.title || room.roomId,
      status: room.getStatus(),
      messageCount: room.metadata.messageCount,
      participants: room.getParticipants(),
    };
  }
}
