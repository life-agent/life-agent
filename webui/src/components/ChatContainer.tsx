import { useState, useCallback, useRef, useEffect } from 'react'
import { flushSync } from 'react-dom'
import type { Session, Message, ToolUse } from '../types'
import { useSSE } from '../hooks/useSSE'
import { generateId } from '../lib/id'
import { MessageList } from './MessageList'
import { InputArea } from './InputArea'

interface ChatContainerProps {
  session: Session
  messages: Message[]
  onMessagesChange: (messages: Message[] | ((prev: Message[]) => Message[])) => void
}

export function ChatContainer({ session, messages, onMessagesChange }: ChatContainerProps) {
  const [streamingContent, setStreamingContent] = useState('')
  const [currentTool, setCurrentTool] = useState<ToolUse | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [compactInfo, setCompactInfo] = useState<{preTokens: number, postTokens: number} | null>(null)
  const streamingContentRef = useRef('')
  const streamingMessageIdRef = useRef<string | null>(null)
  const streamingStartTimeRef = useRef<number | null>(null)
  const messageStartTimesRef = useRef<Record<string, number>>({})

  // Reset state when session changes
  useEffect(() => {
    setStreamingContent('')
    setCurrentTool(null)
    setIsStreaming(false)
    setCompactInfo(null)
    streamingContentRef.current = ''
    streamingMessageIdRef.current = null
    streamingStartTimeRef.current = null
    messageStartTimesRef.current = {}
  }, [session.id])

  const handleDelta = useCallback((event: { delta: { text: string } }) => {
    if (!streamingMessageIdRef.current) {
      streamingMessageIdRef.current = generateId()
      streamingStartTimeRef.current = Date.now()
    }
    const newContent = event.delta.text
    streamingContentRef.current += newContent
    flushSync(() => {
      setStreamingContent(prev => prev + newContent)
    })
  }, [])

  const handleToolStart = useCallback((event: { content_block: { name: string; input: Record<string, unknown> } }) => {
    setCurrentTool({
      name: event.content_block.name,
      input: event.content_block.input,
      status: 'executing'
    })
  }, [])

  const handleToolResult = useCallback((event: { content: Record<string, unknown>; duration?: number }) => {
    setCurrentTool(prev => prev ? {
      ...prev,
      status: 'completed',
      result: JSON.stringify(event.content, null, 2),
      duration: event.duration
    } : null)
    // Clear tool card after a delay
    setTimeout(() => {
      setCurrentTool(null)
    }, 2000)
  }, [])

  const handleMessageStop = useCallback(() => {
    const content = streamingContentRef.current
    const messageId = streamingMessageIdRef.current
    const startTime = streamingStartTimeRef.current
    if (messageId && content && startTime) {
      onMessagesChange(prevMessages => [...prevMessages, {
        id: messageId,
        role: 'assistant',
        content: content,
        startTime: startTime,
        endTime: Date.now()
      }])
      setStreamingContent('')
      streamingContentRef.current = ''
      streamingMessageIdRef.current = null
      streamingStartTimeRef.current = null
    }
    setIsStreaming(false)
    setCurrentTool(null) // Clear the tool card when message completes
  }, [onMessagesChange])

  const handleError = useCallback((error: Error) => {
    console.error('SSE Error:', error)
    setIsStreaming(false)
    setCurrentTool(null)
  }, [])

  const handleCompactComplete = useCallback((preTokens: number, postTokens: number) => {
    console.log(`[Chat] Context compacted: ${preTokens} -> ${postTokens} tokens`)
    setCompactInfo({ preTokens, postTokens })
    // Clear after 5 seconds
    setTimeout(() => {
      setCompactInfo(null)
    }, 5000)
  }, [])

  const { sendMessage, disconnect } = useSSE({
    sessionId: session.id,
    onDelta: handleDelta,
    onToolStart: handleToolStart,
    onToolResult: handleToolResult,
    onMessageStop: handleMessageStop,
    onCompactComplete: handleCompactComplete,
    onError: handleError,
  })

  const handleSendMessage = useCallback(async (content: string) => {
    // Add user message with start time
    const userMessageId = generateId()
    const startTime = Date.now()
    messageStartTimesRef.current[userMessageId] = startTime

    onMessagesChange(prevMessages => [...prevMessages, {
      id: userMessageId,
      role: 'user',
      content,
      startTime: startTime,
      endTime: startTime
    }])

    // Reset state
    setStreamingContent('')
    setCurrentTool(null)
    setIsStreaming(true)
    streamingMessageIdRef.current = generateId()
    streamingStartTimeRef.current = Date.now()

    await sendMessage(content)
  }, [sendMessage, onMessagesChange])

  const handleAbort = useCallback(() => {
    disconnect()
    setIsStreaming(false)
    setCurrentTool(null)
    // Save partial message
    const content = streamingContentRef.current
    const messageId = streamingMessageIdRef.current
    const startTime = streamingStartTimeRef.current
    if (messageId && content && startTime) {
      onMessagesChange(prevMessages => [...prevMessages, {
        id: messageId,
        role: 'assistant',
        content: content + '\n\n_(stopped)_',
        startTime: startTime,
        endTime: Date.now()
      }])
      setStreamingContent('')
      streamingContentRef.current = ''
      streamingMessageIdRef.current = null
      streamingStartTimeRef.current = null
    }
  }, [disconnect, onMessagesChange])

  return (
    <div className="flex flex-col h-[calc(100vh-65px)]">
      <MessageList
        messages={messages}
        streamingContent={streamingContent}
        isStreaming={isStreaming}
        currentTool={currentTool}
      />

      {/* Compact indicator */}
      {compactInfo && (
        <div className="flex items-center justify-center gap-2 text-xs text-gray-500 py-2">
          <span className="inline-block w-2 h-2 rounded-full bg-yellow-500 animate-pulse"></span>
          <span>Context compacted: {compactInfo.preTokens.toLocaleString()} → {compactInfo.postTokens.toLocaleString()} tokens</span>
        </div>
      )}

      <InputArea
        onSend={handleSendMessage}
        onAbort={handleAbort}
        isStreaming={isStreaming}
      />
    </div>
  )
}
