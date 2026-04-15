import { useRef, useEffect, useCallback } from 'react'
import type { Message, ToolUse } from '../types'
import { MessageItem } from './MessageItem'

interface MessageListProps {
  messages: Message[]
  streamingContent: string
  isStreaming: boolean
  currentTool: ToolUse | null
}

export function MessageList({ messages, streamingContent, isStreaming, currentTool }: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const shouldScrollRef = useRef(true)

  // Check if user is near bottom before auto-scrolling
  const isNearBottom = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return true
    const threshold = 100 // pixels from bottom
    return container.scrollHeight - container.scrollTop - container.clientHeight < threshold
  }, [])

  // Auto-scroll to bottom when messages change (only if user is already near bottom)
  useEffect(() => {
    if (!shouldScrollRef.current || !scrollContainerRef.current) return

    // Use RAF to batch scroll with render
    requestAnimationFrame(() => {
      if (scrollContainerRef.current && isNearBottom()) {
        scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight
      }
    })
  }, [messages, streamingContent, isNearBottom])

  // Track user scroll to disable auto-scroll when they scroll up
  const handleScroll = useCallback(() => {
    shouldScrollRef.current = isNearBottom()
  }, [isNearBottom])

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto p-4 space-y-4"
    >
      {messages.map((message, index) => (
        <MessageItem
          key={message.id}
          message={message}
          currentTool={index === messages.length - 1 && message.role === 'assistant' ? currentTool : null}
        />
      ))}

      {/* Streaming message */}
      {isStreaming && streamingContent && (
        <MessageItem
          message={{
            id: 'streaming',
            role: 'assistant',
            content: streamingContent,
            isStreaming: true,
          }}
          currentTool={currentTool}
        />
      )}
    </div>
  )
}
