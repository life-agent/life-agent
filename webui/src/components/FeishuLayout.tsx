import { useState } from 'react'
import { MessageSquare, Users, Settings, Plus, Search } from 'lucide-react'
import type { Agent, Room } from '../types'

interface FeishuLayoutProps {
  rooms: Room[]
  activeRoomId: string
  agents: Agent[]
  onSelectRoom: (roomId: string) => void
  onCreateSingleChat: (agentId: string) => void
  onCreateGroupChat: (agentIds: string[], name: string) => void
  children: React.ReactNode
}

export function FeishuLayout({
  rooms,
  activeRoomId,
  agents,
  onSelectRoom,
  onCreateSingleChat,
  onCreateGroupChat,
  children,
}: FeishuLayoutProps) {
  const [activeNav, setActiveNav] = useState<'messages' | 'contacts'>('messages')
  const [showNewChat, setShowNewChat] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  const handleNewSingleChat = (agentId: string) => {
    onCreateSingleChat(agentId)
    setShowNewChat(false)
  }

  const filteredRooms = rooms.filter(
    (room) =>
      room.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      room.lastMessage?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  return (
    <div className="flex h-screen bg-gray-100">
      {/* Left Navigation Bar */}
      <div className="w-16 bg-[#2e2e2e] flex flex-col items-center py-4">
        <div className="mb-6">
          <div className="w-10 h-10 bg-blue-500 rounded-lg flex items-center justify-center">
            <span className="text-white font-bold text-lg">AI</span>
          </div>
        </div>

        <nav className="flex-1 flex flex-col gap-2">
          <button
            onClick={() => setActiveNav('messages')}
            className={`p-3 rounded-lg transition-colors ${
              activeNav === 'messages'
                ? 'bg-blue-500 text-white'
                : 'text-gray-400 hover:bg-gray-700 hover:text-white'
            }`}
            title="Messages"
          >
            <MessageSquare className="w-6 h-6" />
          </button>

          <button
            onClick={() => setActiveNav('contacts')}
            className={`p-3 rounded-lg transition-colors ${
              activeNav === 'contacts'
                ? 'bg-blue-500 text-white'
                : 'text-gray-400 hover:bg-gray-700 hover:text-white'
            }`}
            title="Contacts"
          >
            <Users className="w-6 h-6" />
          </button>

          <button
            onClick={() => setShowNewChat(true)}
            className="p-3 rounded-lg text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
            title="New Chat"
          >
            <Plus className="w-6 h-6" />
          </button>
        </nav>

        <button
          className="p-3 rounded-lg text-gray-400 hover:bg-gray-700 hover:text-white transition-colors"
          title="Settings"
        >
          <Settings className="w-6 h-6" />
        </button>
      </div>

      {/* Middle Sidebar - Room List or Contacts */}
      <div className="w-72 bg-white border-r border-gray-200 flex flex-col">
        {/* Search Bar */}
        <div className="p-4 border-b border-gray-200">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder={activeNav === 'messages' ? 'Search rooms...' : 'Search contacts...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-gray-100 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {activeNav === 'messages' ? (
            // Room List
            <div className="divide-y divide-gray-100">
              {filteredRooms.map((room) => (
                <button
                  key={room.id}
                  onClick={() => onSelectRoom(room.id)}
                  className={`w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors text-left ${
                    room.id === activeRoomId ? 'bg-blue-50 border-r-2 border-blue-500' : ''
                  }`}
                >
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center text-white font-medium">
                    {room.type === 'group' ? (
                      <Users className="w-5 h-5" />
                    ) : (
                      room.name.charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-gray-900 truncate">{room.name}</div>
                    <div className="text-sm text-gray-500 truncate">{room.lastMessage || 'No messages'}</div>
                  </div>
                  {room.unreadCount > 0 && (
                    <span className="px-2 py-0.5 bg-red-500 text-white text-xs rounded-full">
                      {room.unreadCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            // Contacts List
            <div className="divide-y divide-gray-100">
              <div className="px-4 py-2 text-xs font-medium text-gray-500 uppercase">Agents</div>
              {agents
                .filter((agent) => agent.name.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((agent) => (
                  <button
                    key={agent.id}
                    onClick={() => handleNewSingleChat(agent.id)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-gray-50 transition-colors text-left"
                  >
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center text-white font-medium">
                      {agent.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-gray-900 truncate">{agent.name}</div>
                      <div className="text-sm text-gray-500 truncate">{agent.description}</div>
                    </div>
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Right Content Area - Chat */}
      <div className="flex-1 flex flex-col bg-white min-h-0 overflow-hidden">{children}</div>

      {/* New Chat Modal */}
      {showNewChat && (
        <NewChatModal
          agents={agents}
          onClose={() => setShowNewChat(false)}
          onCreateSingleChat={handleNewSingleChat}
          onCreateGroupChat={onCreateGroupChat}
        />
      )}
    </div>
  )
}

// New Chat Modal Component
interface NewChatModalProps {
  agents: Agent[]
  onClose: () => void
  onCreateSingleChat: (agentId: string) => void
  onCreateGroupChat: (agentIds: string[], name: string) => void
}

function NewChatModal({ agents, onClose, onCreateSingleChat, onCreateGroupChat }: NewChatModalProps) {
  const [mode, setMode] = useState<'single' | 'group'>('single')
  const [selectedAgents, setSelectedAgents] = useState<string[]>([])
  const [groupName, setGroupName] = useState('')

  const toggleAgent = (agentId: string) => {
    setSelectedAgents((prev) =>
      prev.includes(agentId) ? prev.filter((id) => id !== agentId) : [...prev, agentId]
    )
  }

  const handleCreate = () => {
    if (mode === 'single' && selectedAgents.length === 1) {
      onCreateSingleChat(selectedAgents[0])
      onClose()
    } else if (mode === 'group' && selectedAgents.length >= 2) {
      onCreateGroupChat(selectedAgents, groupName || `Group Chat (${selectedAgents.length} agents)`)
      onClose()
    }
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl w-96 max-w-full">
        <div className="p-4 border-b border-gray-200 flex items-center justify-between">
          <h3 className="text-lg font-medium">New Chat</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            ×
          </button>
        </div>

        <div className="p-4">
          {/* Mode Toggle */}
          <div className="flex gap-2 mb-4">
            <button
              onClick={() => {
                setMode('single')
                setSelectedAgents([])
              }}
              className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium ${
                mode === 'single'
                  ? 'bg-blue-500 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Single Chat
            </button>
            <button
              onClick={() => {
                setMode('group')
                setSelectedAgents([])
              }}
              className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium ${
                mode === 'group'
                  ? 'bg-blue-500 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              Group Chat
            </button>
          </div>

          {/* Group Name Input (for group mode) */}
          {mode === 'group' && (
            <input
              type="text"
              placeholder="Group name (optional)"
              value={groupName}
              onChange={(e) => setGroupName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          )}

          {/* Agent List */}
          <div className="max-h-64 overflow-y-auto border border-gray-200 rounded-lg">
            {agents.map((agent) => (
              <label
                key={agent.id}
                className="flex items-center gap-3 p-3 hover:bg-gray-50 cursor-pointer border-b border-gray-100 last:border-0"
              >
                <input
                  type="checkbox"
                  checked={selectedAgents.includes(agent.id)}
                  onChange={() => toggleAgent(agent.id)}
                  className="w-4 h-4 text-blue-500 rounded focus:ring-blue-500"
                />
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-green-400 to-green-600 flex items-center justify-center text-white text-sm font-medium">
                  {agent.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <div className="font-medium text-sm">{agent.name}</div>
                  <div className="text-xs text-gray-500">{agent.description}</div>
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="p-4 border-t border-gray-200 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleCreate}
            disabled={
              mode === 'single'
                ? selectedAgents.length !== 1
                : selectedAgents.length < 2 || !groupName
            }
            className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Create
          </button>
        </div>
      </div>
    </div>
  )
}
