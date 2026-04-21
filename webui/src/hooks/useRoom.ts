import { useEffect, useRef, useCallback, useState } from 'react'
import type { SSEEvent, ContentBlockDeltaEvent, ContentBlockStartEvent, ToolResultEvent, RoomMessage } from '../types'
import { buildUrl } from '../lib/path'

interface UseRoomOptions {
  roomId: string
  userId?: string
  onMessage: (message: RoomMessage) => void
  onDelta?: (messageId: string, delta: ContentBlockDeltaEvent) => void
  onToolStart?: (event: ContentBlockStartEvent) => void
  onToolResult?: (event: ToolResultEvent) => void
  onError: (error: Error) => void
}

/**
 * Phase 2: Room-based SSE connection
 * - Maintains a persistent SSE connection for receiving messages
 * - Uses POST for sending messages
 * - Auto-reconnects with message replay
 */
export function useRoom(options: UseRoomOptions) {
  const [isConnected, setIsConnected] = useState(false)
  const [lastMessageId, setLastMessageId] = useState<string | undefined>(undefined)
  const eventSourceRef = useRef<EventSource | null>(null)
  const reconnectTimerRef = useRef<NodeJS.Timeout | null>(null)
  const receivedMessageIds = useRef<Set<string>>(new Set())

  // Build SSE URL with lastMessageId for replay
  const buildSSEUrl = useCallback(() => {
    const params = new URLSearchParams({
      user_id: options.userId || 'anonymous',
    })
    if (lastMessageId) {
      params.append('last_message_id', lastMessageId)
    }
    return buildUrl(`/api/rooms/${options.roomId}/events?${params.toString()}`)
  }, [options.roomId, options.userId, lastMessageId])

  // Connect to SSE
  const connect = useCallback(() => {
    if (eventSourceRef.current) {
      console.log('[Room] Already connected')
      return
    }

    const url = buildSSEUrl()
    console.log(`[Room] Connecting to: ${url}`)

    const eventSource = new EventSource(url)
    eventSourceRef.current = eventSource

    eventSource.onopen = () => {
      console.log('[Room] Connection opened')
      setIsConnected(true)
    }

    eventSource.onmessage = (e: MessageEvent) => {
      // Heartbeat
      if (e.data.startsWith(':heartbeat')) {
        console.log('[Room] Heartbeat received')
        return
      }

      try {
        const event: SSEEvent = JSON.parse(e.data)
        console.log('[Room] Event:', event.type)

        switch (event.type) {
          case 'message': {
            const roomEvent = event as unknown as { message: RoomMessage }
            const message = roomEvent.message

            // Deduplicate by message ID
            if (receivedMessageIds.current.has(message.id)) {
              console.log('[Room] Duplicate message, skipping:', message.id)
              return
            }
            receivedMessageIds.current.add(message.id)

            // Update last message ID
            setLastMessageId(message.id)
            options.onMessage(message)
            break
          }
          case 'content_block_delta': {
            const deltaEvent = event as ContentBlockDeltaEvent
            // For streaming, we need the message ID from the event context
            // For now, associate with the last received message
            if (options.onDelta && lastMessageId) {
              options.onDelta(lastMessageId, deltaEvent)
            }
            break
          }
          case 'content_block_start': {
            if (options.onToolStart) {
              options.onToolStart(event as ContentBlockStartEvent)
            }
            break
          }
          case 'tool_result': {
            if (options.onToolResult) {
              options.onToolResult(event as ToolResultEvent)
            }
            break
          }
          case 'error': {
            const errorEvent = event as unknown as { error: string }
            console.error('[Room] Server error:', errorEvent)
            options.onError(new Error(errorEvent.error || 'Unknown error'))
            break
          }
        }
      } catch (err) {
        console.error('[Room] Parse error:', err, e.data)
        options.onError(err instanceof Error ? err : new Error(String(err)))
      }
    }

    eventSource.onerror = () => {
      console.log('[Room] Connection error, will reconnect')
      eventSourceRef.current = null
      setIsConnected(false)

      // Clear any existing reconnect timer
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current)
      }

      // Reconnect after 3 seconds
      reconnectTimerRef.current = setTimeout(() => {
        console.log('[Room] Attempting to reconnect...')
        connect()
      }, 3000)
    }
  }, [buildSSEUrl, options, lastMessageId])

  // Disconnect from SSE
  const disconnect = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }

    if (eventSourceRef.current) {
      console.log('[Room] Disconnecting')
      eventSourceRef.current.close()
      eventSourceRef.current = null
      setIsConnected(false)
    }
  }, [])

  // Send message via POST
  const sendMessage = useCallback(async (content: string, parentId?: string): Promise<void> => {
    const url = buildUrl(`/api/rooms/${options.roomId}/messages`)

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        sender_id: options.userId || 'anonymous',
        sender_type: 'user',
        parent_id: parentId,
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Failed to send message: ${errorText}`)
    }

    console.log('[Room] Message sent:', content.slice(0, 50) + '...')
  }, [options.roomId, options.userId])

  // Connect on mount, disconnect on unmount
  useEffect(() => {
    connect()

    return () => {
      disconnect()
    }
  }, [connect, disconnect])

  // Reconnect when roomId changes
  useEffect(() => {
    // Reset state when room changes
    receivedMessageIds.current.clear()
    setLastMessageId(undefined)
    disconnect()
    connect()
  }, [options.roomId])

  return {
    isConnected,
    sendMessage,
    disconnect,
    connect,
  }
}
