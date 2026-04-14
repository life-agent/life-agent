import { useState, useRef, useCallback, useEffect } from 'react'
import { Send, Square } from 'lucide-react'

interface InputAreaProps {
  onSend: (content: string) => void
  onAbort?: () => void
  isStreaming: boolean
}

export function InputArea({ onSend, onAbort, isStreaming }: InputAreaProps) {
  const [content, setContent] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const prevStreamingRef = useRef(isStreaming)

  // Focus textarea when streaming completes
  useEffect(() => {
    if (prevStreamingRef.current && !isStreaming) {
      // Streaming just finished, focus the textarea
      textareaRef.current?.focus()
    }
    prevStreamingRef.current = isStreaming
  }, [isStreaming])

  const handleSend = useCallback(() => {
    if (!content.trim() || isStreaming) return
    onSend(content.trim())
    setContent('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [content, isStreaming, onSend])

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleInput = (e: React.FormEvent<HTMLTextAreaElement>) => {
    const target = e.currentTarget
    target.style.height = 'auto'
    target.style.height = `${Math.min(target.scrollHeight, 200)}px`
  }

  return (
    <div className="border-t border-gray-200 bg-white p-4">
      <div className="max-w-3xl mx-auto flex gap-2">
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onKeyDown={handleKeyDown}
          onInput={handleInput}
          placeholder="Type your message... (Enter to send, Shift+Enter for new line)"
          className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent min-h-[44px] max-h-[200px]"
          disabled={isStreaming}
          rows={1}
        />
        {isStreaming ? (
          <button
            onClick={onAbort}
            className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors flex items-center gap-2"
          >
            <Square className="w-4 h-4" />
            Stop
          </button>
        ) : (
          <button
            onClick={handleSend}
            disabled={!content.trim()}
            className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        )}
      </div>
    </div>
  )
}
