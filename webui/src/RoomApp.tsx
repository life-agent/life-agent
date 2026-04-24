import { useState, useCallback, useEffect } from 'react'
import { RoomContainer } from './components/RoomContainer'
import { RoomSidebar } from './components/RoomSidebar'
import type { Room, Message } from './types'
import { generateId } from './lib/id'
import { buildRootUrl } from './lib/path'
import { Plus } from 'lucide-react'

interface ApiRoom {
  id: string
  name?: string
  status: 'active' | 'paused'
  message_count?: number
  participants?: { id: string; type: 'user' | 'agent' }[]
}

/**
 * Phase 2: Room-based App
 * Uses Room API instead of Session API
 */
function App() {
  const [rooms, setRooms] = useState<Room[]>([])
  const [activeRoomId, setActiveRoomId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)
  const [roomMessages, setRoomMessages] = useState<Record<string, Message[]>>({})

  // Load rooms from server on mount
  useEffect(() => {
    const loadRooms = async () => {
      try {
        // Load rooms and messages in parallel with SSE connection
        const response = await fetch(buildRootUrl('/api/rooms'))
        if (response.ok) {
          const data = await response.json()
          const apiRooms: ApiRoom[] = data.rooms || []

          if (apiRooms.length > 0) {
            const loadedRooms: Room[] = apiRooms.map((r: ApiRoom) => ({
              id: r.id,
              name: r.name || `Room ${r.id.slice(0, 8)}`,
              type: (r.participants?.length || 0) > 2 ? 'group' : 'single',
              status: r.status || 'paused',
              participants: r.participants || [],
              unreadCount: 0,
              updatedAt: Date.now(),
            }))

            // Set rooms and active room immediately for faster SSE connection
            setRooms(loadedRooms)
            // Prefer active room, fallback to first room
            const activeRooms = loadedRooms.filter(r => r.status === 'active')
            setActiveRoomId(activeRooms[0]?.id || loadedRooms[0]?.id)

            // Load messages in background (don't block UI)
            const messagesMap: Record<string, Message[]> = {}
            for (const r of apiRooms) {
              try {
                const msgResponse = await fetch(buildRootUrl(`/api/rooms/${r.id}/messages`))
                if (msgResponse.ok) {
                  const msgData = await msgResponse.json()
                  const uiMessages: Message[] = []
                  for (const msg of msgData.messages || []) {
                    uiMessages.push({
                      id: msg.id,
                      role: msg.senderType === 'user' ? 'user' : 'assistant',
                      senderId: msg.senderId,
                      senderName: msg.senderName,
                      content: msg.content,
                      timestamp: msg.createdAt,
                    })
                  }
                  messagesMap[r.id] = uiMessages
                }
              } catch (e) {
                console.error(`Failed to load messages for room ${r.id}:`, e)
              }
            }
            setRoomMessages(messagesMap)
          } else {
            createNewRoom()
          }
        } else {
          createNewRoom()
        }
      } catch (error) {
        console.error('Failed to load rooms:', error)
        createNewRoom()
      } finally {
        setIsLoading(false)
      }
    }

    loadRooms()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const createNewRoom = useCallback(async () => {
    const roomId = generateId()

    // Create room on server
    try {
      const response = await fetch(buildRootUrl(`/api/rooms/${roomId}`), {
        method: 'GET',
      })
      if (!response.ok) {
        console.error('Failed to create room on server')
      }
    } catch (e) {
      console.error('Failed to create room:', e)
    }

    const newRoom: Room = {
      id: roomId,
      name: 'New Room',
      type: 'single',
      status: 'paused',
      participants: [],
      unreadCount: 0,
      updatedAt: Date.now(),
    }
    setRooms((prev) => [...prev, newRoom])
    setRoomMessages((prev) => ({ ...prev, [newRoom.id]: [] }))
    setActiveRoomId(newRoom.id)
  }, [])

  const switchRoom = useCallback((roomId: string) => {
    setActiveRoomId(roomId)
  }, [])

  const deleteRoom = useCallback(async (roomId: string) => {
    // Delete room on server
    try {
      await fetch(buildRootUrl(`/api/rooms/${roomId}`), {
        method: 'DELETE',
      })
    } catch (e) {
      console.error('Failed to delete room:', e)
    }

    setRooms((prev) => {
      const newRooms = prev.filter((r) => r.id !== roomId)
      if (roomId === activeRoomId && newRooms.length > 0) {
        const activeRooms = newRooms.filter(r => r.status === 'active')
        setActiveRoomId(activeRooms[0]?.id || newRooms[0]?.id)
      } else if (newRooms.length === 0) {
        createNewRoom()
      }
      return newRooms
    })
    setRoomMessages((prev) => {
      const newMessages = { ...prev }
      delete newMessages[roomId]
      return newMessages
    })
  }, [activeRoomId, createNewRoom])

  const renameRoom = useCallback((roomId: string, newName: string) => {
    setRooms((prev) =>
      prev.map((r) => (r.id === roomId ? { ...r, name: newName } : r))
    )
  }, [])

  const toggleRoomStatus = useCallback(async (roomId: string) => {
    const room = rooms.find(r => r.id === roomId)
    if (!room) return

    const newStatus = room.status === 'active' ? 'paused' : 'active'
    const endpoint = newStatus === 'active' ? 'resume' : 'pause'

    try {
      const response = await fetch(buildRootUrl(`/api/rooms/${roomId}/${endpoint}`), {
        method: 'POST',
      })
      if (response.ok) {
        setRooms((prev) =>
          prev.map((r) => (r.id === roomId ? { ...r, status: newStatus } : r))
        )
      }
    } catch (e) {
      console.error(`Failed to ${endpoint} room:`, e)
    }
  }, [rooms])

  const updateRoomMessages = useCallback(
    (roomId: string, messages: Message[] | ((prev: Message[]) => Message[])) => {
      setRoomMessages((prev) => {
        const currentMessages = prev[roomId] || []
        const newMessages =
          typeof messages === 'function' ? messages(currentMessages) : messages
        return { ...prev, [roomId]: newMessages }
      })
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

  const activeRoom = rooms.find((r) => r.id === activeRoomId) || rooms[0]
  const currentMessages = activeRoom ? (roomMessages[activeRoom.id] || []) : []

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <RoomSidebar
        rooms={rooms}
        activeRoomId={activeRoomId}
        onSwitchRoom={switchRoom}
        onDeleteRoom={deleteRoom}
        onRenameRoom={renameRoom}
        onToggleStatus={toggleRoomStatus}
      />

      {/* Main content */}
      <div className="flex-1 flex flex-col">
        <header className="border-b border-gray-200 bg-white">
          <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
            <h1 className="text-xl font-semibold text-gray-900">
              Life Agent
            </h1>
            <button
              onClick={createNewRoom}
              className="flex items-center gap-2 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Room
            </button>
          </div>
        </header>
        <main className="flex-1 max-w-3xl w-full mx-auto">
          {activeRoom && (
            <RoomContainer
              room={activeRoom}
              messages={currentMessages}
              onMessagesChange={(messages) =>
                updateRoomMessages(activeRoomId, messages)
              }
            />
          )}
        </main>
      </div>
    </div>
  )
}

export default App
