import { useRef, useEffect } from 'react'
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

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight
    }
  }, [messages, streamingContent])

  return (
    <div
      ref={scrollContainerRef}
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
