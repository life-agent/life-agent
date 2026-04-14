import { useEffect, useRef, useCallback, useState } from 'react'
import type {
  SSEEvent,
  ContentBlockDeltaEvent,
  ContentBlockStartEvent,
  ToolResultEvent,
} from '../types'
import { buildUrl } from '../lib/path'

interface UseSSEOptions {
  sessionId: string
  onDelta: (event: ContentBlockDeltaEvent) => void
  onToolStart: (event: ContentBlockStartEvent) => void
  onToolResult: (event: ToolResultEvent) => void
  onMessageStop: () => void
  onCompactComplete: (preTokens: number, postTokens: number) => void
  onError: (error: Error) => void
}

export function useSSE(options: UseSSEOptions) {
  const [isConnected, setIsConnected] = useState(false)
  const eventSourceRef = useRef<EventSource | null>(null)

  const disconnect = useCallback(() => {
    if (eventSourceRef.current) {
      console.log('[SSE] Disconnecting')
      eventSourceRef.current.close()
      eventSourceRef.current = null
      setIsConnected(false)
    }
  }, [])

  useEffect(() => {
    return () => {
      disconnect()
    }
  }, [disconnect])

  const sendMessage = useCallback(async (content: string) => {
    // Close any existing connection before sending new message
    if (eventSourceRef.current) {
      disconnect()
    }

    const response = await fetch(buildUrl(`/api/sessions/${options.sessionId}/messages`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    })

    if (!response.ok) {
      throw new Error('Failed to send message')
    }

    console.log('[SSE] Message sent, connecting to SSE')
    // Connect to SSE after sending message, passing content as query param
    const encodedContent = encodeURIComponent(content)
    const url = buildUrl(`/api/sessions/${options.sessionId}/stream?content=${encodedContent}`)

    console.log(`[SSE] Connecting to: ${url}`)

    const eventSource = new EventSource(url)
    eventSourceRef.current = eventSource

    eventSource.onopen = () => {
      console.log('[SSE] Connection opened')
      setIsConnected(true)
    }

    eventSource.onmessage = (e: MessageEvent) => {
      try {
        const event: SSEEvent = JSON.parse(e.data)
        console.log('[SSE] Event:', event.type)

        switch (event.type) {
          case 'content_block_delta':
            options.onDelta(event as ContentBlockDeltaEvent)
            break
          case 'content_block_start':
            options.onToolStart(event as ContentBlockStartEvent)
            break
          case 'tool_result':
            options.onToolResult(event as ToolResultEvent)
            break
          case 'compact_complete':
            const compactEvent = event as unknown as { preTokens: number; postTokens: number }
            options.onCompactComplete(compactEvent.preTokens, compactEvent.postTokens)
            break
          case 'message_stop':
            console.log('[SSE] Message stop, closing connection')
            eventSource.close()
            eventSourceRef.current = null
            setIsConnected(false)
            options.onMessageStop()
            break
          case 'error':
            console.error('[SSE] Server error:', event)
            options.onError(new Error((event as unknown as { error: string }).error || 'Unknown error'))
            break
        }
      } catch (err) {
        console.error('[SSE] Parse error:', err, e.data)
        options.onError(err instanceof Error ? err : new Error(String(err)))
      }
    }

    eventSource.onerror = () => {
      console.log('[SSE] Connection error')
      eventSourceRef.current = null
      setIsConnected(false)
    }
  }, [options, disconnect])

  return {
    isConnected,
    sendMessage,
    disconnect,
  }
}
