import { useState, useCallback, useRef } from 'react'
import { MessageList } from './MessageList'
import { InputArea } from './InputArea'
import { useRoom } from '../hooks/useRoom'
import type { Room, Message, RoomMessage, ToolUse } from '../types'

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
  const [isSending, setIsSending] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [currentTool, setCurrentTool] = useState<ToolUse | null>(null)
  const streamingMessageIdRef = useRef<string | null>(null)

  const handleMessage = useCallback((roomMessage: RoomMessage) => {
    console.log('[RoomContainer] Received message:', roomMessage)

    // Reset streaming state when a complete message arrives
    if (roomMessage.senderType === 'agent') {
      setStreamingContent('')
      setIsStreaming(false)
      setIsSending(false)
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
  }, [onMessagesChange])

  const handleDelta = useCallback((messageId: string, delta: { delta: { type: string; text: string } }) => {
    const text = delta.delta?.text
    if (!text) return

    // Track streaming message ID
    if (streamingMessageIdRef.current !== messageId) {
      streamingMessageIdRef.current = messageId
      setStreamingContent(text)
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
    setIsSending(false)
    setIsStreaming(false)
    setStreamingContent('')
    setCurrentTool(null)
    streamingMessageIdRef.current = null
  }, [])

  const { isConnected, sendMessage, disconnect } = useRoom({
    roomId: room.id,
    userId,
    onMessage: handleMessage,
    onDelta: handleDelta,
    onToolStart: handleToolStart,
    onToolResult: handleToolResult,
    onError: handleError,
  })

  const handleSend = useCallback(async (content: string) => {
    if (!content.trim() || isSending) return

    setIsSending(true)
    setIsStreaming(true)
    setStreamingContent('')
    setCurrentTool(null)

    // Don't add user message here - it will come via SSE with server-assigned ID
    try {
      await sendMessage(content)
      // Reset isSending after message is successfully sent
      setIsSending(false)
    } catch (error) {
      console.error('[RoomContainer] Send failed:', error)
      setIsSending(false)
      setIsStreaming(false)
    }
  }, [isSending, sendMessage])

  const handleAbort = useCallback(() => {
    disconnect()
    setIsSending(false)
    setIsStreaming(false)
    setStreamingContent('')
    setCurrentTool(null)
  }, [disconnect])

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
          isStreaming={isStreaming}
          currentTool={currentTool}
        />
      </div>

      {/* Input area */}
      <div className="border-t border-gray-200 bg-white flex-shrink-0">
        <InputArea
          onSend={handleSend}
          onAbort={handleAbort}
          isStreaming={isStreaming}
        />
      </div>
    </div>
  )
}
