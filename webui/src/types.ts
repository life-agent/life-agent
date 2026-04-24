// Types for Life Agent WebUI

// Room Message Types (Phase 2)
export interface RoomMessage {
  id: string
  roomId: string
  senderId: string
  senderName: string
  senderType: 'user' | 'agent' | 'system'
  content: string
  createdAt: number
  parentId?: string
}

// Agent info
export interface Agent {
  id: string
  name: string
  description?: string
}

// Room info
export interface Room {
  id: string
  name: string
  type: 'single' | 'group'
  status: 'active' | 'paused'
  participants: RoomParticipant[]
  lastMessage?: string
  unreadCount: number
  updatedAt: number
}

// Room participant
export interface RoomParticipant {
  id: string
  name: string
  type: 'user' | 'agent'
  joinedAt?: number
}

export interface Session {
  id: string
  name?: string
  createdAt?: number
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  senderId?: string
  senderName?: string
  content: string
  isStreaming?: boolean
  timestamp?: number
  startTime?: number
  endTime?: number
}

export interface ToolUse {
  name: string
  input: Record<string, unknown>
  status: 'pending' | 'executing' | 'completed'
  result?: string
  duration?: number
}

// SSE Event Types
export type SSEEventType =
  | 'message_start'
  | 'content_block_start'
  | 'content_block_delta'
  | 'content_block_stop'
  | 'message_stop'
  | 'tool_result'
  | 'compact_complete'
  | 'error'
  | 'message'
  | 'content_delta' // Phase 2: room message event

export interface SSEEvent {
  type: SSEEventType
}

export interface ContentBlockDeltaEvent extends SSEEvent {
  type: 'content_block_delta'
  delta: {
    type: 'text'
    text: string
  }
}

export interface ContentDeltaEvent extends SSEEvent {
  type: 'content_delta'
  messageId: string
  senderId: string
  senderName: string
  delta: string
}

export interface ContentBlockStartEvent extends SSEEvent {
  type: 'content_block_start'
  content_block: {
    type: 'tool_use'
    id: string
    name: string
    input: Record<string, unknown>
  }
}

export interface ToolResultEvent extends SSEEvent {
  type: 'tool_result'
  tool_use_id: string
  content: Record<string, unknown>
  duration?: number
}

export interface MessageStopEvent extends SSEEvent {
  type: 'message_stop'
}

export interface CompactCompleteEvent extends SSEEvent {
  type: 'compact_complete'
  preTokens: number
  postTokens: number
}

export interface ErrorEvent extends SSEEvent {
  type: 'error'
  error: string
}
