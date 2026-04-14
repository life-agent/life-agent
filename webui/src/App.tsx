import { useState, useCallback, useEffect } from 'react'
import { ChatContainer } from './components/ChatContainer'
import { SessionSidebar } from './components/SessionSidebar'
import type { Session, Message } from './types'
import { generateId } from './lib/id'
import { buildUrl } from './lib/path'
import { Plus } from 'lucide-react'

interface ApiSession {
  session_id: string
  created_at: number
  message_count?: number
}

function App() {
  const [sessions, setSessions] = useState<Session[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string>('')
  const [isLoading, setIsLoading] = useState(true)
  const [sessionMessages, setSessionMessages] = useState<Record<string, Message[]>>({})

  // Load sessions from server on mount
  useEffect(() => {
    const loadSessions = async () => {
      try {
        const response = await fetch(buildUrl('/api/sessions'))
        if (response.ok) {
          const data = await response.json()
          const apiSessions: ApiSession[] = data.sessions || []

          if (apiSessions.length > 0) {
            const loadedSessions: Session[] = apiSessions.map((s: ApiSession) => ({
              id: s.session_id,
              name: `Session ${s.session_id.slice(0, 8)}`,
              createdAt: s.created_at,
            }))

            setSessions(loadedSessions)
            setActiveSessionId(loadedSessions[0].id)

            // Load messages for each session
            const messagesMap: Record<string, Message[]> = {}
            for (const s of apiSessions) {
              try {
                const msgResponse = await fetch(buildUrl(`/api/sessions/${s.session_id}/messages`))
                if (msgResponse.ok) {
                  const msgData = await msgResponse.json()
                  // Convert complex messages to simple format
                  const simpleMessages: Message[] = []
                  for (const msg of msgData.messages || []) {
                    if (typeof msg.content === 'string') {
                      simpleMessages.push({
                        id: generateId(),
                        role: msg.role,
                        content: msg.content,
                        timestamp: msg.timestamp,
                        startTime: msg.timestamp,
                        endTime: msg.timestamp,
                      })
                    }
                  }
                  messagesMap[s.session_id] = simpleMessages
                }
              } catch (e) {
                console.error(`Failed to load messages for session ${s.session_id}:`, e)
              }
            }
            setSessionMessages(messagesMap)
          } else {
            createNewSession()
          }
        } else {
          createNewSession()
        }
      } catch (error) {
        console.error('Failed to load sessions:', error)
        createNewSession()
      } finally {
        setIsLoading(false)
      }
    }

    loadSessions()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const createNewSession = useCallback(() => {
    const newSession: Session = {
      id: generateId(),
      name: 'New Session',
      createdAt: Date.now(),
    }
    setSessions(prev => [...prev, newSession])
    setSessionMessages(prev => ({ ...prev, [newSession.id]: [] }))
    setActiveSessionId(newSession.id)
  }, [])

  const switchSession = useCallback((sessionId: string) => {
    setActiveSessionId(sessionId)
  }, [])

  const deleteSession = useCallback(async (sessionId: string) => {
    setSessions(prev => {
      const newSessions = prev.filter(s => s.id !== sessionId)
      if (sessionId === activeSessionId && newSessions.length > 0) {
        setActiveSessionId(newSessions[0].id)
      } else if (newSessions.length === 0) {
        createNewSession()
      }
      return newSessions
    })
    setSessionMessages(prev => {
      const newMessages = { ...prev }
      delete newMessages[sessionId]
      return newMessages
    })
  }, [activeSessionId, createNewSession])

  const renameSession = useCallback((sessionId: string, newName: string) => {
    setSessions(prev =>
      prev.map(s =>
        s.id === sessionId ? { ...s, name: newName } : s
      )
    )
  }, [])

  const updateSessionMessages = useCallback((sessionId: string, messages: Message[] | ((prev: Message[]) => Message[])) => {
    setSessionMessages(prev => {
      const currentMessages = prev[sessionId] || []
      const newMessages = typeof messages === 'function' ? messages(currentMessages) : messages
      return { ...prev, [sessionId]: newMessages }
    })
  }, [])

  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-gray-600">Loading...</div>
      </div>
    )
  }

  const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0]
  const currentMessages = activeSession ? (sessionMessages[activeSession.id] || []) : []

  return (
    <div className="min-h-screen bg-gray-50 flex">
      {/* Sidebar */}
      <SessionSidebar
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSwitchSession={switchSession}
        onDeleteSession={deleteSession}
        onRenameSession={renameSession}
      />

      {/* Main content */}
      <div className="flex-1 flex flex-col">
        <header className="border-b border-gray-200 bg-white">
          <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
            <h1 className="text-xl font-semibold text-gray-900">
              Life Agent
            </h1>
            <button
              onClick={createNewSession}
              className="flex items-center gap-2 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Session
            </button>
          </div>
        </header>
        <main className="flex-1 max-w-3xl w-full mx-auto">
          {activeSession && (
            <ChatContainer
              session={activeSession}
              messages={currentMessages}
              onMessagesChange={(messages) => updateSessionMessages(activeSessionId, messages)}
            />
          )}
        </main>
      </div>
    </div>
  )
}

export default App
