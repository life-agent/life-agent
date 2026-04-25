import { useState, useCallback, useEffect } from 'react'
import { FeishuLayout } from './components/FeishuLayout'
import { RoomContainer } from './components/RoomContainer'
import type { Room, Agent, Message } from './types'
import { generateId } from './lib/id'
import { buildRootUrl } from './lib/path'

/**
 * Feishu-style App
 * Unified interface for single chat and group chat with multiple agents
 */
function App() {
  const [rooms, setRooms] = useState<Room[]>([])
  const [activeRoomId, setActiveRoomId] = useState<string>('')
  const [agents, setAgents] = useState<Agent[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [roomMessages, setRoomMessages] = useState<Record<string, Message[]>>({})
  const [userId] = useState(() => `user_${generateId()}`)

  // Load agents (contacts) and rooms on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        // Load agents
        const agentsResponse = await fetch(buildRootUrl('/api/agents'))
        if (agentsResponse.ok) {
          const agentsData = await agentsResponse.json()
          setAgents(agentsData.agents || [])
        }

        // Load rooms
        const roomsResponse = await fetch(buildRootUrl('/api/rooms'))
        if (roomsResponse.ok) {
          const roomsData = await roomsResponse.json()
          const loadedRooms: Room[] = (roomsData.rooms || []).map((r: any) => ({
            id: r.id,
            name: r.name || `Room ${r.id.slice(0, 8)}`,
            type: r.participants?.length > 2 ? 'group' : 'single',
            status: r.status || 'paused',
            participants: r.participants || [],
            unreadCount: 0,
            updatedAt: Date.now(),
          }))
          setRooms(loadedRooms)

          // Load messages for each room
          for (const room of loadedRooms) {
            try {
              const msgResponse = await fetch(buildRootUrl(`/api/rooms/${room.id}/messages`))
              if (msgResponse.ok) {
                const msgData = await msgResponse.json()
                const messages: Message[] = (msgData.messages || []).map((msg: any) => ({
                  id: msg.id,
                  role: msg.senderType === 'user' ? 'user' : 'assistant',
                  senderId: msg.senderId,
                  senderName: msg.senderName,
                  content: msg.content,
                  timestamp: msg.createdAt,
                }))
                setRoomMessages((prev) => ({ ...prev, [room.id]: messages }))
              }
            } catch (e) {
              console.error(`Failed to load messages for room ${room.id}:`, e)
            }
          }

          // Set first room as active if exists
          if (loadedRooms.length > 0 && !activeRoomId) {
            setActiveRoomId(loadedRooms[0].id)
          }
        }
      } catch (error) {
        console.error('Failed to load data:', error)
      } finally {
        setIsLoading(false)
      }
    }

    loadData()
  }, [])

  // Toggle room status
  const toggleRoomStatus = useCallback((roomId: string) => {
    setRooms((prev) =>
      prev.map((r) =>
        r.id === roomId
          ? { ...r, status: r.status === 'active' ? 'paused' : 'active', updatedAt: Date.now() }
          : r
      )
    )
  }, [])

  // Create single chat with an agent
  const createSingleChat = useCallback(
    async (agentId: string) => {
      const agent = agents.find((a) => a.id === agentId)
      if (!agent) return

      try {
        const response = await fetch(buildRootUrl('/api/rooms'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: agent.name,
            agent_ids: [agentId],
            user_id: userId,
          }),
        })

        if (response.ok) {
          const data = await response.json()
          const newRoom: Room = {
            id: data.room_id,
            name: data.name,
            type: 'single',
            status: 'paused',
            participants: data.participants,
            unreadCount: 0,
            updatedAt: Date.now(),
          }
          setRooms((prev) => [newRoom, ...prev])
          setActiveRoomId(newRoom.id)
          setRoomMessages((prev) => ({ ...prev, [newRoom.id]: [] }))
        }
      } catch (e) {
        console.error('Failed to create single chat:', e)
      }
    },
    [agents, userId]
  )

  // Create group chat with multiple agents
  const createGroupChat = useCallback(
    async (agentIds: string[], name: string) => {
      try {
        const response = await fetch(buildRootUrl('/api/rooms'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            agent_ids: agentIds,
            user_id: userId,
          }),
        })

        if (response.ok) {
          const data = await response.json()
          const newRoom: Room = {
            id: data.room_id,
            name: data.name,
            type: 'group',
            status: 'paused',
            participants: data.participants,
            unreadCount: 0,
            updatedAt: Date.now(),
          }
          setRooms((prev) => [newRoom, ...prev])
          setActiveRoomId(newRoom.id)
          setRoomMessages((prev) => ({ ...prev, [newRoom.id]: [] }))
        }
      } catch (e) {
        console.error('Failed to create group chat:', e)
      }
    },
    [userId]
  )

  const switchRoom = useCallback(async (roomId: string) => {
    setActiveRoomId(roomId)
    // Clear unread count when switching to room
    setRooms((prev) =>
      prev.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r))
    )
    // Reload messages for this room
    try {
      const msgResponse = await fetch(buildRootUrl(`/api/rooms/${roomId}/messages`))
      if (msgResponse.ok) {
        const msgData = await msgResponse.json()
        const messages: Message[] = (msgData.messages || []).map((msg: any) => ({
          id: msg.id,
          role: msg.senderType === 'user' ? 'user' : 'assistant',
          senderId: msg.senderId,
          senderName: msg.senderName,
          content: msg.content,
          timestamp: msg.createdAt,
        }))
        setRoomMessages((prev) => ({ ...prev, [roomId]: messages }))
      }
    } catch (e) {
      console.error(`Failed to reload messages for room ${roomId}:`, e)
    }
  }, [])

  const updateRoomMessages = useCallback(
    (roomId: string, messages: Message[] | ((prev: Message[]) => Message[])) => {
      setRoomMessages((prev) => {
        const currentMessages = prev[roomId] || []
        const newMessages =
          typeof messages === 'function' ? messages(currentMessages) : messages
        return { ...prev, [roomId]: newMessages }
      })

      // Update last message in room list
      const lastMsg =
        typeof messages === 'function'
          ? null
          : (messages as Message[])[(messages as Message[]).length - 1]
      if (lastMsg) {
        setRooms((prev) =>
          prev.map((r) =>
            r.id === roomId
              ? { ...r, lastMessage: lastMsg.content.slice(0, 50), updatedAt: Date.now() }
              : r
          )
        )
      }
    },
    []
  )

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  const activeRoom = rooms.find((r) => r.id === activeRoomId)
  const currentMessages = activeRoom ? roomMessages[activeRoom.id] || [] : []

  return (
    <FeishuLayout
      rooms={rooms}
      activeRoomId={activeRoomId}
      agents={agents}
      onSelectRoom={switchRoom}
      onCreateSingleChat={createSingleChat}
      onCreateGroupChat={createGroupChat}
      onToggleRoomStatus={toggleRoomStatus}
    >
      {activeRoom ? (
        <RoomContainer
          room={activeRoom}
          messages={currentMessages}
          onMessagesChange={(messages) => updateRoomMessages(activeRoomId, messages)}
          userId={userId}
        />
      ) : (
        <div className="flex-1 flex items-center justify-center text-gray-400">
          <div className="text-center">
            <div className="text-4xl mb-4">💬</div>
            <div>Select a chat or start a new conversation</div>
          </div>
        </div>
      )}
    </FeishuLayout>
  )
}

export default App
