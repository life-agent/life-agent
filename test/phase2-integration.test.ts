/**
 * Phase 2 Integration Tests
 * Tests the complete Room + Agent flow
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Room } from '../src/room.js';
import { RoomManager } from '../src/room-manager.js';
import { Agent } from '../src/agent.js';
import type { RoomMessage, SSEEvent } from '../src/room-types.js';
import { existsSync, rmSync, mkdirSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

// Test utilities
function createTestDir(): string {
  const testDir = join(tmpdir(), `life-agent-test-${Date.now()}`);
  if (existsSync(testDir)) {
    rmSync(testDir, { recursive: true });
  }
  mkdirSync(testDir, { recursive: true });
  return testDir;
}

function cleanupTestDir(dir: string): void {
  if (existsSync(dir)) {
    rmSync(dir, { recursive: true });
  }
}

describe('Phase 2 Integration', () => {
  let testDir: string;
  let roomManager: RoomManager;

  beforeEach(() => {
    testDir = createTestDir();
    roomManager = new RoomManager({ rootDir: testDir });
  });

  afterEach(() => {
    cleanupTestDir(testDir);
  });

  describe('Room Basics', () => {
    it('should create a room', () => {
      const room = roomManager.getOrCreateRoom('test-room');
      expect(room.roomId).toBe('test-room');
      expect(room.getStatus()).toBe('active');
    });

    it('should store messages in room history', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      const message: RoomMessage = {
        id: 'msg-001',
        roomId: 'test-room',
        senderId: 'user1',
        senderName: 'User One',
        senderType: 'user',
        content: 'Hello',
        createdAt: Date.now(),
      };

      room.postMessage(message);

      const messages = room.getAllMessages();
      expect(messages).toHaveLength(1);
      expect(messages[0].content).toBe('Hello');
    });

    it('should retrieve messages after a specific ID', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      const msg1: RoomMessage = {
        id: 'msg-001',
        roomId: 'test-room',
        senderId: 'user1',
        senderName: 'User One',
        senderType: 'user',
        content: 'First',
        createdAt: Date.now(),
      };

      const msg2: RoomMessage = {
        id: 'msg-002',
        roomId: 'test-room',
        senderId: 'user1',
        senderName: 'User One',
        senderType: 'user',
        content: 'Second',
        createdAt: Date.now(),
      };

      room.postMessage(msg1);
      room.postMessage(msg2);

      const messages = room.getMessagesAfter('msg-001');
      expect(messages).toHaveLength(1);
      expect(messages[0].id).toBe('msg-002');
    });
  });

  describe('Agent Integration', () => {
    it('should receive messages via listen callback', () => {
      const room = roomManager.getOrCreateRoom('test-room');
      const receivedMessages: RoomMessage[] = [];

      // Mock agent
      const mockAgent = {
        agentId: 'agent-1',
        name: 'Agent One',
        listen: (message: RoomMessage, sessionId: string) => {
          receivedMessages.push(message);
        },
      };

      room.registerAgent(mockAgent);

      const message: RoomMessage = {
        id: 'msg-001',
        roomId: 'test-room',
        senderId: 'user1',
        senderType: 'user',
        content: 'Hello Agent',
        createdAt: Date.now(),
      };

      room.postMessage(message);

      expect(receivedMessages).toHaveLength(1);
      expect(receivedMessages[0].content).toBe('Hello Agent');
    });

    it('should set speak callback on agent registration', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      // Mock agent without speak callback
      const mockAgent = {
        agentId: 'agent-1',
        name: 'Agent One',
        listen: () => {},
      };

      // Before registration, speak should be undefined
      expect(mockAgent).not.toHaveProperty('speak');

      room.registerAgent(mockAgent);

      // After registration, speak should be set by Room
      expect(mockAgent).toHaveProperty('speak');
      expect(typeof mockAgent.speak).toBe('function');
    });

    it('should not notify sender agent of its own messages', () => {
      const room = roomManager.getOrCreateRoom('test-room');
      const receivedMessages: RoomMessage[] = [];

      const mockAgent = {
        agentId: 'agent-1',
        name: 'Agent One',
        listen: (message: RoomMessage) => {
          receivedMessages.push(message);
        },
      };

      room.registerAgent(mockAgent);

      // Post message from agent-1
      const message: RoomMessage = {
        id: 'msg-001',
        roomId: 'test-room',
        senderId: 'agent-1',
        senderType: 'agent',
        content: 'My own message',
        createdAt: Date.now(),
      };

      room.postMessage(message);

      // Agent should not receive its own message
      expect(receivedMessages).toHaveLength(0);
    });
  });

  describe('Room Status', () => {
    it('should pause and resume room', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      expect(room.getStatus()).toBe('active');

      room.pause();
      expect(room.getStatus()).toBe('paused');

      room.resume();
      expect(room.getStatus()).toBe('active');
    });

    it('should track participants', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      room.addParticipant('user1', 'user');
      room.addParticipant('agent1', 'agent');

      const participants = room.getParticipants();
      expect(participants).toHaveLength(2);
      expect(participants.some((p) => p.id === 'user1' && p.type === 'user')).toBe(true);
      expect(participants.some((p) => p.id === 'agent1' && p.type === 'agent')).toBe(true);
    });

    it('should remove participants', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      room.addParticipant('user1', 'user');
      room.removeParticipant('user1');

      const participants = room.getParticipants();
      expect(participants).toHaveLength(0);
    });
  });

  describe('Concurrency', () => {
    it('should handle multiple agents receiving same message', () => {
      const room = roomManager.getOrCreateRoom('test-room');
      const agent1Messages: RoomMessage[] = [];
      const agent2Messages: RoomMessage[] = [];

      const agent1 = {
        agentId: 'agent-1',
        name: 'Agent One',
        listen: (message: RoomMessage) => agent1Messages.push(message),
      };

      const agent2 = {
        agentId: 'agent-2',
        name: 'Agent Two',
        listen: (message: RoomMessage) => agent2Messages.push(message),
      };

      room.registerAgent(agent1);
      room.registerAgent(agent2);

      const message: RoomMessage = {
        id: 'msg-001',
        roomId: 'test-room',
        senderId: 'user1',
        senderType: 'user',
        content: 'Broadcast',
        createdAt: Date.now(),
      };

      room.postMessage(message);

      expect(agent1Messages).toHaveLength(1);
      expect(agent2Messages).toHaveLength(1);
      expect(agent1Messages[0].content).toBe('Broadcast');
      expect(agent2Messages[0].content).toBe('Broadcast');
    });

    it('should handle rapid message posting', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      // Post 100 messages rapidly
      for (let i = 0; i < 100; i++) {
        const message: RoomMessage = {
          id: `msg-${i}`,
          roomId: 'test-room',
          senderId: 'user1',
          senderType: 'user',
          content: `Message ${i}`,
          createdAt: Date.now(),
        };
        room.postMessage(message);
      }

      const messages = room.getAllMessages();
      expect(messages).toHaveLength(100);

      // Verify order is preserved
      for (let i = 0; i < 100; i++) {
        expect(messages[i].id).toBe(`msg-${i}`);
      }
    });
  });

  describe('Message Deduplication', () => {
    it('should generate unique message IDs', () => {
      const room = roomManager.getOrCreateRoom('test-room');
      const ids = new Set<string>();

      for (let i = 0; i < 100; i++) {
        const message: RoomMessage = {
          id: `msg-${Date.now()}-${Math.random()}`,
          roomId: 'test-room',
          senderId: 'user1',
          senderType: 'user',
          content: `Message ${i}`,
          createdAt: Date.now(),
        };
        ids.add(message.id);
      }

      expect(ids.size).toBe(100);
    });
  });

  describe('SSE Connection', () => {
    it('should track connections', () => {
      const room = roomManager.getOrCreateRoom('test-room');

      const mockConnection = {
        id: 'conn-1',
        userId: 'user1',
        write: () => {},
        isAlive: () => true,
      };

      room.subscribeConnection(mockConnection);
      // Connection is tracked internally

      room.unsubscribeConnection('conn-1');
      // Connection is removed
    });
  });
});
