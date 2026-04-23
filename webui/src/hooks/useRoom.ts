import { useEffect, useRef, useCallback, useState } from 'react'
import type { SSEEvent, ContentBlockStartEvent, ToolResultEvent, RoomMessage, ContentDeltaEvent } from '../types'
import { buildRootUrl } from '../lib/path'

interface UseRoomOptions {
  roomId: string
  userId?: string
  onMessage: (message: RoomMessage) => void
  onDelta?: (messageId: string, delta: ContentDeltaEvent) => void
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
  const eventSourceRef = useRef<EventSource | null>(null)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const receivedMessageIds = useRef<Set<string>>(new Set())
  const lastMessageIdRef = useRef<string | undefined>(undefined)
  const optionsRef = useRef(options)
  const roomIdRef = useRef(options.roomId)
  const userIdRef = useRef(options.userId)

  // Update refs when options change (except roomId which is handled separately)
  useEffect(() => {
    optionsRef.current = options
    userIdRef.current = options.userId
    // Note: roomIdRef is updated in the reconnection effect below
  })

  // Connect to SSE
  const connect = useCallback(() => {
    if (eventSourceRef.current) {
      console.log('[Room] Already connected')
      return
    }

    // Build URL with lastMessageId for replay
    const params = new URLSearchParams({
      user_id: userIdRef.current || 'anonymous',
    })
    if (lastMessageIdRef.current) {
      params.append('last_message_id', lastMessageIdRef.current)
    }
    const url = buildRootUrl(`/api/rooms/${roomIdRef.current}/events?${params.toString()}`)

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
            lastMessageIdRef.current = message.id
            optionsRef.current.onMessage(message)
            break
          }
          case 'content_delta': {
            const deltaEvent = event as unknown as ContentDeltaEvent
            if (optionsRef.current.onDelta) {
              // Use messageId directly from the event
              optionsRef.current.onDelta(deltaEvent.messageId, deltaEvent)
            }
            break
          }
          case 'content_block_start': {
            if (optionsRef.current.onToolStart) {
              optionsRef.current.onToolStart(event as ContentBlockStartEvent)
            }
            break
          }
          case 'tool_result': {
            if (optionsRef.current.onToolResult) {
              optionsRef.current.onToolResult(event as ToolResultEvent)
            }
            break
          }
          case 'error': {
            const errorEvent = event as unknown as { error: string }
            console.error('[Room] Server error:', errorEvent)
            optionsRef.current.onError(new Error(errorEvent.error || 'Unknown error'))
            break
          }
        }
      } catch (err) {
        console.error('[Room] Parse error:', err, e.data)
        optionsRef.current.onError(err instanceof Error ? err : new Error(String(err)))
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
  }, []) // No dependencies - uses refs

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
    const url = buildRootUrl(`/api/rooms/${roomIdRef.current}/messages`)

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        sender_id: userIdRef.current || 'anonymous',
        sender_name: userIdRef.current || 'Anonymous User',
        sender_type: 'user',
        parent_id: parentId,
      }),
    })

    if (!response.ok) {
      const errorText = await response.text()
      throw new Error(`Failed to send message: ${errorText}`)
    }

    console.log('[Room] Message sent:', content.slice(0, 50) + '...')
  }, [])

  // Connect on mount, disconnect on unmount
  useEffect(() => {
    connect()

    return () => {
      disconnect()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Reconnect when roomId changes
  useEffect(() => {
    const currentRoomId = options.roomId
    if (roomIdRef.current !== currentRoomId) {
      // Reset state when room changes
      receivedMessageIds.current.clear()
      lastMessageIdRef.current = undefined
      disconnect()
      roomIdRef.current = currentRoomId
      connect()
    }
  }, [options.roomId]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    isConnected,
    sendMessage,
    disconnect,
    connect,
  }
}
