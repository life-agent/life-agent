import { useRef, useEffect, useCallback, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Message, ToolUse } from '../types'
import { MessageItem } from './MessageItem'

interface MessageListProps {
  messages: Message[]
  streamingContent: string
  streamingSenderName?: string
  isStreaming: boolean
  currentTool: ToolUse | null
}

export function MessageList({ messages, streamingContent, streamingSenderName, isStreaming, currentTool }: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [isLoadingHistory, setIsLoadingHistory] = useState(false)
  const lastMessageCountRef = useRef(messages.length)

  // Check if scrolled to bottom
  const checkIsAtBottom = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return true
    const threshold = 50 // pixels from bottom
    const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight
    return distanceFromBottom < threshold
  }, [])

  // Scroll to bottom
  const scrollToBottom = useCallback((smooth = false) => {
    const container = scrollContainerRef.current
    if (!container) return
    container.scrollTo({
      top: container.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    })
  }, [])

  // Handle scroll events
  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current
    if (!container) return

    const atBottom = checkIsAtBottom()
    setIsAtBottom(atBottom)

    // Load history when scrolling to top
    if (container.scrollTop === 0 && messages.length >= 20) {
      // Trigger history load - this would typically call an API
      // For now, we'll just show a loading indicator
      setIsLoadingHistory(true)
      // TODO: Implement actual history loading
      setTimeout(() => setIsLoadingHistory(false), 500)
    }
  }, [checkIsAtBottom, messages.length])

  // Auto-scroll when new messages arrive (only if already at bottom)
  useEffect(() => {
    const container = scrollContainerRef.current
    if (!container) return

    const newMessageCount = messages.length
    const hasNewMessages = newMessageCount > lastMessageCountRef.current

    if (hasNewMessages && isAtBottom) {
      // Use requestAnimationFrame to ensure DOM is updated
      requestAnimationFrame(() => {
        scrollToBottom(true)
      })
    }

    lastMessageCountRef.current = newMessageCount
  }, [messages.length, isAtBottom, scrollToBottom])

  // Scroll to bottom on initial load if no messages or few messages
  useEffect(() => {
    if (messages.length <= 5) {
      scrollToBottom()
    }
  }, [])

  // Scroll to bottom when streaming content updates (if at bottom)
  useEffect(() => {
    if (isStreaming && isAtBottom && streamingContent) {
      requestAnimationFrame(() => {
        scrollToBottom()
      })
    }
  }, [streamingContent, isStreaming, isAtBottom, scrollToBottom])

  return (
    <div className="relative h-full">
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto p-4 space-y-4 scroll-smooth"
      >
        {/* History loading indicator */}
        {isLoadingHistory && (
          <div className="text-center py-2 text-gray-500 text-sm">
            <span className="animate-pulse">Loading history...</span>
          </div>
        )}

        {/* Messages */}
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
              senderName: streamingSenderName,
              isStreaming: true,
            }}
            currentTool={currentTool}
          />
        )}

        {/* Empty state */}
        {messages.length === 0 && !isStreaming && (
          <div className="flex flex-col items-center justify-center h-full text-gray-400">
            <div className="text-4xl mb-4">💬</div>
            <div className="text-sm">No messages yet. Start a conversation!</div>
          </div>
        )}
      </div>

      {/* Scroll to bottom button */}
      {!isAtBottom && messages.length > 0 && (
        <button
          onClick={() => scrollToBottom(true)}
          className="absolute bottom-4 right-4 bg-blue-500 text-white rounded-full p-2 shadow-lg hover:bg-blue-600 transition-all"
          title="Scroll to bottom"
        >
          <ChevronDown className="w-5 h-5" />
          {isStreaming && (
            <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full animate-pulse" />
          )}
        </button>
      )}
    </div>
  )
}
