import { useState } from 'react'
import type { ToolUse } from '../types'
import { ChevronDown, ChevronUp, Loader2, CheckCircle2 } from 'lucide-react'

interface ToolExecutionCardProps {
  tool: ToolUse
}

export function ToolExecutionCard({ tool }: ToolExecutionCardProps) {
  const [isExpanded, setIsExpanded] = useState(true)

  const getStatusIcon = () => {
    switch (tool.status) {
      case 'executing':
        return <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
      case 'completed':
        return <CheckCircle2 className="w-4 h-4 text-green-500" />
      default:
        return null
    }
  }

  const getStatusText = () => {
    switch (tool.status) {
      case 'executing':
        return 'Executing...'
      case 'completed':
        return tool.duration ? `Completed in ${tool.duration}ms` : 'Completed'
      default:
        return ''
    }
  }

  return (
    <div className="my-2 rounded-lg border border-gray-200 bg-gray-50 overflow-hidden">
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full px-3 py-2 flex items-center justify-between hover:bg-gray-100 transition-colors"
      >
        <div className="flex items-center gap-2">
          {getStatusIcon()}
          <span className="font-medium text-sm text-gray-700">{tool.name}</span>
          <span className="text-xs text-gray-500">{getStatusText()}</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-gray-400" />
        ) : (
          <ChevronDown className="w-4 h-4 text-gray-400" />
        )}
      </button>

      {isExpanded && (
        <div className="px-3 pb-3 space-y-2">
          <div>
            <div className="text-xs font-medium text-gray-500 mb-1">Input:</div>
            <pre className="text-xs bg-white p-2 rounded border border-gray-200 overflow-x-auto">
              {JSON.stringify(tool.input, null, 2)}
            </pre>
          </div>
          {tool.result && (
            <div>
              <div className="text-xs font-medium text-gray-500 mb-1">Result:</div>
              <pre className="text-xs bg-white p-2 rounded border border-gray-200 overflow-x-auto">
                {tool.result}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
