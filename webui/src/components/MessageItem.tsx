import type { Message, ToolUse } from '../types'
import { User, Bot } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { ToolExecutionCard } from './ToolExecutionCard'

interface MessageItemProps {
  message: Message
  currentTool?: ToolUse | null
}

function formatTime(timestamp: number | undefined): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  return date.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function formatDuration(startTime: number | undefined, endTime: number | undefined): string {
  if (!startTime || !endTime) return ''
  const duration = Math.round((endTime - startTime) / 1000)
  if (duration < 60) {
    return `${duration}s`
  }
  const minutes = Math.floor(duration / 60)
  const seconds = duration % 60
  return `${minutes}m ${seconds}s`
}

export function MessageItem({ message, currentTool }: MessageItemProps) {
  const isUser = message.role === 'user'
  const startTimeStr = formatTime(message.startTime || message.timestamp)
  const endTimeStr = formatTime(message.endTime)
  const durationStr = formatDuration(message.startTime || message.timestamp, message.endTime)

  // Get display name: senderName > senderId > default
  const displayName = message.senderName || message.senderId || (isUser ? 'User' : 'Agent')

  return (
    <div className="flex gap-3 flex-row">
      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
        isUser ? 'bg-blue-500' : 'bg-gray-200'
      }`}>
        {isUser ? (
          <User className="w-5 h-5 text-white" />
        ) : (
          <Bot className="w-5 h-5 text-gray-600" />
        )}
      </div>

      <div className="flex-1 max-w-[80%] text-left">
        {/* Sender name */}
        <div className="text-xs text-gray-500 mb-1 font-medium">
          {displayName}
        </div>
        <div className={`inline-block rounded-lg px-4 py-2 ${
          isUser
            ? 'bg-blue-500 text-white'
            : 'bg-white border border-gray-200'
        }`}>
          {isUser ? (
            <div className="prose prose-sm max-w-none prose-invert">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
            </div>
          ) : (
            <div className="prose prose-sm max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {message.content}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {/* Timestamp */}
        <div className="mt-1 text-xs text-gray-400 flex items-center gap-2">
          {startTimeStr && (
            <span>
              {isUser ? '发送' : '开始'}: {startTimeStr}
            </span>
          )}
          {endTimeStr && (
            <>
              <span className="text-gray-300">|</span>
              <span>
                {isUser ? '发送完成' : '完成'}: {endTimeStr}
              </span>
            </>
          )}
          {durationStr && !message.isStreaming && (
            <>
              <span className="text-gray-300">|</span>
              <span>耗时: {durationStr}</span>
            </>
          )}
          {message.isStreaming && (
            <span className="text-blue-400 animate-pulse">生成中...</span>
          )}
        </div>

        {/* Show current tool execution for assistant messages */}
        {!isUser && currentTool && (
          <ToolExecutionCard tool={currentTool} />
        )}
      </div>
    </div>
  )
}
