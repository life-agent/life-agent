import { useState } from 'react'
import type { Room } from '../types'
import { MessageSquare, Trash2, Edit2, Check, X, Play, Pause } from 'lucide-react'

interface RoomSidebarProps {
  rooms: Room[]
  activeRoomId: string
  onSwitchRoom: (roomId: string) => void
  onDeleteRoom: (roomId: string) => void
  onRenameRoom: (roomId: string, newName: string) => void
  onToggleStatus: (roomId: string) => void
}

export function RoomSidebar({
  rooms,
  activeRoomId,
  onSwitchRoom,
  onDeleteRoom,
  onRenameRoom,
  onToggleStatus,
}: RoomSidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')

  const handleStartEdit = (room: Room) => {
    setEditingId(room.id)
    setEditName(room.name || '')
  }

  const handleSaveEdit = (roomId: string) => {
    if (editName.trim()) {
      onRenameRoom(roomId, editName.trim())
    }
    setEditingId(null)
    setEditName('')
  }

  const handleCancelEdit = () => {
    setEditingId(null)
    setEditName('')
  }

  const formatTime = (timestamp?: number) => {
    if (!timestamp) return ''
    const date = new Date(timestamp)
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }

  // Group rooms by status
  const activeRooms = rooms.filter(r => r.status === 'active')
  const pausedRooms = rooms.filter(r => r.status === 'paused')

  const renderRoomItem = (room: Room) => (
    <li
      key={room.id}
      className={`group ${
        room.id === activeRoomId ? 'bg-blue-50' : 'hover:bg-gray-100'
      }`}
    >
      {editingId === room.id ? (
        <div className="px-3 py-3 flex items-center gap-2">
          <input
            type="text"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveEdit(room.id)
              if (e.key === 'Escape') handleCancelEdit()
            }}
            className="flex-1 text-sm border border-gray-300 rounded px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-500"
            autoFocus
          />
          <button
            onClick={() => handleSaveEdit(room.id)}
            className="p-1 text-green-600 hover:bg-green-100 rounded"
          >
            <Check className="w-4 h-4" />
          </button>
          <button
            onClick={handleCancelEdit}
            className="p-1 text-red-600 hover:bg-red-100 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <button
          onClick={() => onSwitchRoom(room.id)}
          className="w-full px-3 py-3 flex items-start gap-3 text-left"
        >
          <MessageSquare className={`w-5 h-5 mt-0.5 flex-shrink-0 ${
            room.id === activeRoomId ? 'text-blue-500' : 'text-gray-400'
          }`} />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-medium text-gray-900 truncate">
              {room.name || 'New Room'}
            </div>
            <div className="text-xs text-gray-500">
              {formatTime(room.updatedAt)}
            </div>
          </div>
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={(e) => {
                e.stopPropagation()
                onToggleStatus(room.id)
              }}
              className={`p-1 rounded ${
                room.status === 'active'
                  ? 'text-green-600 hover:bg-green-100'
                  : 'text-gray-400 hover:bg-gray-200'
              }`}
              title={room.status === 'active' ? 'Pause room' : 'Resume room'}
            >
              {room.status === 'active' ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4" />
              )}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation()
                handleStartEdit(room)
              }}
              className="p-1 text-gray-400 hover:text-blue-600 hover:bg-blue-100 rounded"
            >
              <Edit2 className="w-4 h-4" />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation()
                onDeleteRoom(room.id)
              }}
              className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-100 rounded"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </button>
      )}
    </li>
  )

  return (
    <div className="w-64 bg-gray-50 border-r border-gray-200 flex flex-col h-full">
      <div className="p-4 border-b border-gray-200">
        <h2 className="text-sm font-semibold text-gray-700">Rooms</h2>
      </div>

      <div className="flex-1 overflow-y-auto">
        {rooms.length === 0 ? (
          <div className="p-4 text-sm text-gray-500">No rooms</div>
        ) : (
          <>
            {/* Active Rooms Section */}
            {activeRooms.length > 0 && (
              <div className="mb-2">
                <div className="px-4 py-2 bg-green-50 border-b border-green-100">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-500"></div>
                    <span className="text-xs font-medium text-green-700">
                      Active ({activeRooms.length})
                    </span>
                  </div>
                </div>
                <ul className="divide-y divide-gray-100">
                  {activeRooms.map(renderRoomItem)}
                </ul>
              </div>
            )}

            {/* Paused Rooms Section */}
            {pausedRooms.length > 0 && (
              <div>
                <div className="px-4 py-2 bg-gray-100 border-b border-gray-200">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-gray-400"></div>
                    <span className="text-xs font-medium text-gray-600">
                      Paused ({pausedRooms.length})
                    </span>
                  </div>
                </div>
                <ul className="divide-y divide-gray-100">
                  {pausedRooms.map(renderRoomItem)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
