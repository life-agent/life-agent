import { useState, useCallback, useRef } from 'react'
import { MessageList } from './MessageList'
import { InputArea } from './InputArea'
import { useRoom } from '../hooks/useRoom'
import type { Room, Message, RoomMessage, ToolUse, ContentDeltaEvent } from '../types'

interface RoomContainerProps {
  room: Room
  messages: Message[]
  onMessagesChange: (messages: Message[] | ((prev: Message[]) => Message[])) => void
  userId?: string
}

/**
 * Phase 2: Room-based chat container
 * Uses useRoom hook for persistent SSE connection
 */
export function RoomContainer({ room, messages, onMessagesChange, userId }: RoomContainerProps) {
  const [streamingContent, setStreamingContent] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [currentTool, setCurrentTool] = useState<ToolUse | null>(null)
  const [streamingSenderName, setStreamingSenderName] = useState<string>('')
  const streamingMessageIdRef = useRef<string | null>(null)

  const handleMessage = useCallback((roomMessage: RoomMessage) => {
    // Verify message belongs to this room
    if (roomMessage.roomId !== room.id) {
      console.log(`[RoomContainer] Ignoring message from different room: ${roomMessage.roomId} vs ${room.id}`)
      return
    }

    console.log('[RoomContainer] Received message:', roomMessage)

    // Reset streaming state when a complete agent message arrives
    if (roomMessage.senderType === 'agent') {
      setStreamingContent('')
      setIsStreaming(false)
      setStreamingSenderName('')
      setCurrentTool(null)
      streamingMessageIdRef.current = null
    }

    // Convert RoomMessage to Message format
    const newMessage: Message = {
      id: roomMessage.id,
      role: roomMessage.senderType === 'user' ? 'user' : 'assistant',
      senderId: roomMessage.senderId,
      senderName: roomMessage.senderName,
      content: roomMessage.content,
      timestamp: roomMessage.createdAt,
    }

    onMessagesChange((prev) => {
      // Check if message already exists
      const exists = prev.some((m) => m.id === newMessage.id)
      if (exists) {
        return prev
      }
      return [...prev, newMessage]
    })
  }, [onMessagesChange, room.id])

  const handleDelta = useCallback((messageId: string, delta: ContentDeltaEvent) => {
    const text = delta.delta
    if (!text) return

    // First delta of a new message - start streaming
    if (streamingMessageIdRef.current !== messageId) {
      streamingMessageIdRef.current = messageId
      setStreamingContent(text)
      setStreamingSenderName(delta.senderName || '')
      setIsStreaming(true)
    } else {
      setStreamingContent((prev) => prev + text)
    }
  }, [])

  const handleToolStart = useCallback((event: { content_block: { type: string; id: string; name: string; input: Record<string, unknown> } }) => {
    const tool: ToolUse = {
      name: event.content_block.name,
      input: event.content_block.input,
      status: 'executing',
    }
    setCurrentTool(tool)
  }, [])

  const handleToolResult = useCallback((event: { tool_use_id: string; content: Record<string, unknown> }) => {
    setCurrentTool((prev) => {
      if (!prev) return null
      return {
        ...prev,
        status: 'completed',
        result: JSON.stringify(event.content, null, 2),
      }
    })
  }, [])

  const handleError = useCallback((error: Error) => {
    console.error('[RoomContainer] Error:', error)
    setIsStreaming(false)
    setStreamingContent('')
    setCurrentTool(null)
    streamingMessageIdRef.current = null
  }, [])

  const { isConnected, sendMessage } = useRoom({
    roomId: room.id,
    userId,
    onMessage: handleMessage,
    onDelta: handleDelta,
    onToolStart: handleToolStart,
    onToolResult: handleToolResult,
    onError: handleError,
  })

  const handleSend = useCallback(async (content: string) => {
    if (!content.trim()) return

    // Just send - no UI state changes
    try {
      await sendMessage(content)
    } catch (error) {
      console.error('[RoomContainer] Send failed:', error)
    }
  }, [sendMessage])

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Connection status */}
      <div className="px-4 py-2 border-b border-gray-200 bg-white flex items-center justify-between flex-shrink-0">
        <div className="text-sm text-gray-600">
          Room: <span className="font-medium">{room.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <div
            className={`w-2 h-2 rounded-full ${
              isConnected ? 'bg-green-500' : 'bg-red-500'
            }`}
          />
          <span className="text-xs text-gray-500">
            {isConnected ? 'Connected' : 'Disconnected'}
          </span>
        </div>
      </div>

      {/* Message list - takes remaining space */}
      <div className="flex-1 min-h-0">
        <MessageList
          messages={messages}
          streamingContent={streamingContent}
          streamingSenderName={streamingSenderName}
          isStreaming={isStreaming}
          currentTool={currentTool}
        />
      </div>

      {/* Input area */}
      <div className="border-t border-gray-200 bg-white flex-shrink-0">
        <InputArea
          onSend={handleSend}
        />
      </div>
    </div>
  )
}
