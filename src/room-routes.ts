/**
 * Room Routes - Fastify routes for Room API
 */

import type { FastifyInstance } from 'fastify';
import type { RoomManager } from './room-manager.js';
import type { RoomMessage, RoomAgent } from './room-types.js';
import type { Logger } from './types.js';

export interface RoomRoutesOptions {
  roomManager: RoomManager;
  /** Map of agentId -> RoomAgent for looking up agent instances */
  agents?: Map<string, RoomAgent>;
  logger?: Logger;
}

/**
 * Generate unique message ID
 */
function generateMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Register Room API routes
 */
export function registerRoomRoutes(
  app: FastifyInstance,
  options: RoomRoutesOptions
): void {
  const { roomManager, agents = new Map(), logger } = options;
  const apiPrefix = '/api/rooms';

  // List all rooms
  app.get(apiPrefix, async () => {
    const rooms = roomManager.listRooms();
    return {
      rooms: rooms.map((roomId) => roomManager.getRoomInfo(roomId)),
    };
  });

  // Create/Get room info
  app.get(`${apiPrefix}/:roomId`, async (request, _reply) => {
    const { roomId } = request.params as { roomId: string };
    const room = roomManager.getOrCreateRoom(roomId);

    return {
      room_id: roomId,
      name: room.metadata.title || roomId,
      status: room.getStatus(),
      message_count: room.metadata.messageCount,
      participants: room.getParticipants(),
    };
  });

  // Delete room
  app.delete(`${apiPrefix}/:roomId`, async (request) => {
    const { roomId } = request.params as { roomId: string };
    const deleted = roomManager.deleteRoom(roomId);

    if (!deleted) {
      return { room_id: roomId, deleted: false, error: 'Room not found' };
    }

    return { room_id: roomId, deleted: true };
  });

  // Post message to room
  app.post(`${apiPrefix}/:roomId/messages`, async (request, reply) => {
    const { roomId } = request.params as { roomId: string };
    const body = request.body as {
      content?: string;
      sender_id?: string;
      sender_name?: string;
      sender_type?: 'user' | 'agent' | 'system';
      parent_id?: string;
    };

    const content = body.content || '';
    const senderId = body.sender_id || 'anonymous';
    const senderType = body.sender_type || 'user';

    if (!content) {
      reply.code(400);
      return { error: 'Content is required' };
    }

    const message: RoomMessage = {
      id: generateMessageId(),
      roomId,
      senderId,
      senderName: body.sender_name || senderId, // Use provided name or fallback to ID
      senderType,
      content,
      createdAt: Date.now(),
      parentId: body.parent_id,
    };

    const room = roomManager.getOrCreateRoom(roomId);
    room.postMessage(message);

    logger?.info(`Posted message to room ${roomId}: ${content.slice(0, 50)}...`);

    return {
      message_id: message.id,
      room_id: roomId,
      created_at: message.createdAt,
    };
  });

  // Get room messages
  app.get(`${apiPrefix}/:roomId/messages`, async (request) => {
    const { roomId } = request.params as { roomId: string };
    const query = request.query as { after?: string; limit?: string };
    const after = query.after;
    const limit = query.limit ? parseInt(query.limit, 10) : undefined;

    const room = roomManager.getOrCreateRoom(roomId);
    let messages = after ? room.getMessagesAfter(after) : room.getAllMessages();

    if (limit) {
      messages = messages.slice(-limit);
    }

    return {
      room_id: roomId,
      messages,
      count: messages.length,
    };
  });

  // SSE endpoint for room events (long-lived connection)
  app.get(`${apiPrefix}/:roomId/events`, async (request, reply) => {
    const { roomId } = request.params as { roomId: string };
    const query = request.query as { last_message_id?: string; user_id?: string };
    const lastMessageId = query.last_message_id;
    const userId = query.user_id || 'anonymous';

    logger?.info(`SSE connection established for room ${roomId}, user ${userId}`);

    const room = roomManager.getOrCreateRoom(roomId);

    // Setup SSE headers
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });

    // Flush headers immediately to establish connection
    reply.raw.write(':ok\n\n');

    // Send missed messages if reconnected
    if (lastMessageId) {
      const missedMessages = room.getMessagesAfter(lastMessageId);
      for (const msg of missedMessages) {
        const event = {
          type: 'message' as const,
          message: msg,
        };
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    }

    // Create connection object
    const connectionId = `${userId}_${Date.now()}`;
    const connection = {
      id: connectionId,
      userId,
      write: (data: string) => {
        try {
          reply.raw.write(data);
        } catch (err) {
          logger?.warn(`Failed to write to connection ${connectionId}: ${err}`);
        }
      },
      isAlive: () => !reply.raw.destroyed,
    };

    // Subscribe to room
    room.subscribeConnection(connection);

    // Send heartbeat every 30 seconds
    const heartbeatInterval = setInterval(() => {
      if (connection.isAlive()) {
        reply.raw.write(`:heartbeat\n\n`);
      } else {
        clearInterval(heartbeatInterval);
      }
    }, 30000);

    // Handle disconnect
    request.raw.on('close', () => {
      clearInterval(heartbeatInterval);
      room.unsubscribeConnection(connectionId);
      logger?.info(`SSE connection ${connectionId} closed for room ${roomId}`);
    });

    // Keep connection alive
    await new Promise(() => {});
  });

  // Pause room
  app.post(`${apiPrefix}/:roomId/pause`, async (request) => {
    const { roomId } = request.params as { roomId: string };
    const room = roomManager.getOrCreateRoom(roomId);
    room.pause();

    return { room_id: roomId, status: 'paused' };
  });

  // Resume room
  app.post(`${apiPrefix}/:roomId/resume`, async (request) => {
    const { roomId } = request.params as { roomId: string };
    const room = roomManager.getOrCreateRoom(roomId);
    room.resume();

    return { room_id: roomId, status: 'active' };
  });

  // Add participant
  app.post(`${apiPrefix}/:roomId/participants`, async (request, reply) => {
    const { roomId } = request.params as { roomId: string };
    const body = request.body as { user_id?: string; agent_id?: string; name?: string };

    const room = roomManager.getOrCreateRoom(roomId);

    if (body.user_id) {
      room.addParticipant(body.user_id, 'user', body.name);
      return { room_id: roomId, user_id: body.user_id, action: 'added' };
    }

    if (body.agent_id) {
      // Look up agent instance from the agents map
      const agent = agents.get(body.agent_id);
      if (agent) {
        // Register agent to room - this starts/resumes the agent's heartbeat
        room.registerAgent(agent);
      } else {
        // Agent not found in memory, just add as participant
        room.addParticipant(body.agent_id, 'agent', body.name);
      }
      return { room_id: roomId, agent_id: body.agent_id, action: 'added' };
    }

    reply.code(400);
    return { error: 'user_id or agent_id is required' };
  });

  // Remove participant
  app.delete(`${apiPrefix}/:roomId/participants/:participantId`, async (request) => {
    const { roomId, participantId } = request.params as { roomId: string; participantId: string };
    const room = roomManager.getOrCreateRoom(roomId);
    room.removeParticipant(participantId);

    return { room_id: roomId, participant_id: participantId, action: 'removed' };
  });

  logger?.info('Room routes registered');
}
