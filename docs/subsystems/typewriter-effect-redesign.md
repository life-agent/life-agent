# 打字机效果改造设计文档

## 一、需求澄清

### 1.1 核心原则

1. **发送与接收完全解耦**
   - 发送消息 = 纯 POST 请求，发送后只清空输入框
   - 发送不引起 SSE 重建、不禁用输入框、不改变按钮状态
   - 接收消息 = 纯 SSE 监听，与发送无关

2. **输入框永远可用**
   - 没有禁用输入框的任何需求
   - 用户可以在等待 Agent 回复时继续输入并发送下一条消息

3. **没有停止按钮**
   - 发送按钮永远是 Send
   - 没有 Stop / Abort 功能

4. **消息可靠性**
   - SSE 断线自动重连
   - 重连后通过 `last_message_id` 拉取离线期间消息
   - 客户端用 `Set` 去重，保证不重复

### 1.2 当前问题

- 后端 `Room.handleAgentSpeak()` 从未将 delta 事件广播给客户端
- 前端 `handleSend()` 在发送时就设置 `isStreaming = true`，导致输入框被禁用、按钮变成 Stop
- 前端收不到 delta，打字机效果无法触发

---

## 二、数据流设计

### 2.1 用户发送消息

```
用户输入 ──► 点击 Send
                  │
                  ▼
            POST /api/rooms/{roomId}/messages
            { content, sender_id, sender_name, sender_type }
                  │
                  ▼
            Room.postMessage()
            ├── 写入 history.jsonl
            ├── broadcastToUsers() ──► SSE: { type: 'message', message }
            └── notifyAgents() ──► Agent.listen()
                  │
                  ▼
            输入框清空，保持可输入
```

### 2.2 Agent 流式回复

```
Agent.listen() ──► pendingInputs.push()
                        │
                   heartbeat (10s)
                        │
                        ▼
                   Agent.processSession()
                        │
                        ▼
                   session.stream() ──► QueryEngine ──► LLM API
                        │
                        ▼
                   收集 events[] (content_block_delta, tool_use, ...)
                        │
                        ▼
                   speak(sessionId, events, senderId)
                        │
                        ▼
                   Room.handleAgentSpeak()  [改造核心]
                   ├── 预生成 messageId
                   ├── 遍历 events:
                   │   对每个 content_block_delta ──► broadcastEvent()
                   │   SSE: { type: 'content_delta', messageId, senderId, senderName, delta }
                   ├── 收集完整 content
                   ├── postMessage() ──► SSE: { type: 'message', message }
                   └── broadcastEvent() ──► SSE: { type: 'message_stop', messageId }
```

### 2.3 前端渲染时序

```
用户点击 Send
    │
    ▼
输入框清空（保持可输入，按钮仍是 Send）
    │
    ▼
SSE: { type: 'message', message: { senderType: 'user', ... } }
    │
    ▼
MessageList 渲染用户消息
    │
    ▼
... 等待 Agent 处理 ...
    │
    ▼
SSE: { type: 'content_delta', messageId: 'msg_1', delta: '你' }
    │
    ▼
RoomContainer.handleDelta()
├── 首次收到 msg_1 的 delta: setIsStreaming(true)
└── setStreamingContent('你')
    │
    ▼
MessageList 渲染打字机临时消息: "你"
    │
    ▼
SSE: { type: 'content_delta', messageId: 'msg_1', delta: '好' }
    │
    ▼
RoomContainer.handleDelta()
└── setStreamingContent('你好')
    │
    ▼
MessageList 渲染打字机临时消息: "你好"
    │
    ▼
SSE: { type: 'message', message: { id: 'msg_1', content: '你好', senderType: 'agent', ... } }
    │
    ▼
RoomContainer.handleMessage()
├── 检测到 senderType === 'agent'
├── setIsStreaming(false)
├── setStreamingContent('')
└── streamingMessageIdRef.current = null
    │
    ▼
MessageList 打字机临时消息消失，渲染完整消息
    │
    ▼
SSE: { type: 'message_stop', messageId: 'msg_1' }
    │
    ▼
（可选处理：双重保险确保流式状态已关闭）
```

---

## 三、后端改造

### 3.1 文件：`src/room.ts`

#### 改造 `handleAgentSpeak()`

```typescript
private handleAgentSpeak(sessionId: string, events: SSEEvent[], senderId: string): void {
  // sessionId is the roomId
  if (sessionId !== this.roomId) {
    this.logger.warn(`Agent speak to wrong room: ${sessionId}`);
    return;
  }

  // 预生成 messageId，贯穿整个流式过程
  const messageId = this.generateMessageId();
  const agent = this.agents.get(senderId);
  const senderName = agent?.name || senderId;

  // 收集完整内容
  let content = '';

  for (const event of events) {
    if (event.type === 'content_block_delta' && event.delta?.text) {
      // 实时广播每一个 delta
      this.broadcastEvent({
        type: 'content_delta',
        messageId,
        senderId,
        senderName,
        delta: event.delta.text,
      });
      content += event.delta.text;
    }
  }

  if (!content) {
    this.logger.debug('Agent speak with no text content');
    return;
  }

  // 保存并广播完整消息
  const message: RoomMessage = {
    id: messageId,
    roomId: this.roomId,
    senderId,
    senderName,
    senderType: 'agent',
    content,
    createdAt: Date.now(),
  };
  this.postMessage(message);

  // 广播流式结束
  this.broadcastEvent({
    type: 'message_stop',
    messageId,
  });
}
```

#### 新增 `broadcastEvent()`

```typescript
/**
 * Broadcast a raw event to all online user connections
 */
private broadcastEvent(event: { type: string; [key: string]: unknown }): void {
  const data = `data: ${JSON.stringify(event)}\n\n`;

  for (const [id, conn] of this.connections) {
    if (conn.isAlive()) {
      try {
        conn.write(data);
      } catch (error) {
        this.logger.warn(`Failed to write to connection ${id}:`, error);
        this.connections.delete(id);
      }
    } else {
      this.connections.delete(id);
    }
  }
}
```

### 3.2 事件格式

| 事件类型 | 发送时机 | 数据结构 |
|---------|---------|---------|
| `message` | 任何消息（用户/Agent/系统）写入历史后 | `{ type: 'message', message: RoomMessage }` |
| `content_delta` | Agent 回复的每一个 token | `{ type: 'content_delta', messageId, senderId, senderName, delta: string }` |
| `message_stop` | Agent 流式回复结束 | `{ type: 'message_stop', messageId }` |

---

## 四、前端改造

### 4.1 文件：`webui/src/types.ts`

添加 `content_delta` 事件类型：

```typescript
export type SSEEventType =
  | 'message_start'
  | 'content_block_start'
  | 'content_block_delta'
  | 'content_block_stop'
  | 'message_stop'
  | 'tool_result'
  | 'compact_complete'
  | 'error'
  | 'message'
  | 'content_delta'  // 新增

export interface ContentDeltaEvent extends SSEEvent {
  type: 'content_delta'
  messageId: string
  senderId: string
  senderName: string
  delta: string
}
```

### 4.2 文件：`webui/src/hooks/useRoom.ts`

新增 `content_delta` 分支，直接使用事件中的 `messageId`：

```typescript
case 'content_delta': {
  const deltaEvent = event as unknown as ContentDeltaEvent
  if (optionsRef.current.onDelta) {
    // 直接使用事件中的 messageId，不再依赖 lastMessageIdRef
    optionsRef.current.onDelta(deltaEvent.messageId, deltaEvent)
  }
  break
}
```

### 4.3 文件：`webui/src/components/RoomContainer.tsx`

#### 状态简化

- **删除 `isSending` 状态**——发送不需要跟踪状态
- **保留 `isStreaming`**——由 delta 事件驱动
- **保留 `streamingContent`**——由 delta 事件驱动
- **删除 `onAbort` 处理**——没有停止需求

#### `handleSend` 改造

```typescript
const handleSend = useCallback(async (content: string) => {
  if (!content.trim()) return

  // 只发送，不修改任何 UI 状态
  try {
    await sendMessage(content)
  } catch (error) {
    console.error('[RoomContainer] Send failed:', error)
  }
}, [sendMessage])
```

#### `handleDelta` 改造

```typescript
const handleDelta = useCallback((messageId: string, delta: ContentDeltaEvent) => {
  const text = delta.delta
  if (!text) return

  // 第一个 delta 到达时启动打字机
  if (streamingMessageIdRef.current !== messageId) {
    streamingMessageIdRef.current = messageId
    setStreamingContent(text)
    setIsStreaming(true)
  } else {
    setStreamingContent((prev) => prev + text)
  }
}, [])
```

#### `handleMessage` 改造

```typescript
const handleMessage = useCallback((roomMessage: RoomMessage) => {
  // 收到 Agent 的完整消息时，关闭打字机状态
  if (roomMessage.senderType === 'agent') {
    setStreamingContent('')
    setIsStreaming(false)
    streamingMessageIdRef.current = null
  }

  // ... 转换为 Message 并添加到列表 ...
}, [onMessagesChange])
```

#### `useRoom` 调用

```typescript
const { isConnected, sendMessage } = useRoom({
  roomId: room.id,
  userId,
  onMessage: handleMessage,
  onDelta: handleDelta,
  onToolStart: handleToolStart,
  onToolResult: handleToolResult,
  onError: handleError,
  // 删除 onAbort 相关
})
```

### 4.4 文件：`webui/src/components/InputArea.tsx`

#### 简化 props

```typescript
interface InputAreaProps {
  onSend: (content: string) => void
  // 删除：onAbort、isStreaming
}
```

#### 移除禁用逻辑

- **textarea 移除 `disabled` 属性**——永远可输入
- **删除 Stop 按钮**——只保留 Send 按钮
- **删除 `useEffect` focus 逻辑**——不再依赖 `isStreaming`

#### 简化后的组件

```typescript
export function InputArea({ onSend }: InputAreaProps) {
  const [content, setContent] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const handleSend = useCallback(() => {
    if (!content.trim()) return
    onSend(content.trim())
    setContent('')
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }, [content, onSend])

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
          placeholder="Type your message..."
          className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent min-h-[44px] max-h-[200px]"
          rows={1}
        />
        <button
          onClick={handleSend}
          disabled={!content.trim()}
          className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
        >
          <Send className="w-4 h-4" />
          Send
        </button>
      </div>
    </div>
  )
}
```

---

## 五、边界情况

### 5.1 用户刷新页面

- SSE 断线，自动重连
- 重连时发送 `last_message_id`
- 服务端返回离线期间的完整消息（`type: 'message'`）
- **不会收到 delta 事件**（流式过程已结束）
- 用户看到的是完整消息，无打字机效果——正确行为

### 5.2 多用户同时在线

- 所有在线用户都会收到同一套 `content_delta` 流
- 每个用户独立维护自己的 `streamingContent` 状态
- 完整消息到达后，各自打字机状态被重置

### 5.3 Agent 不回复（沉默）

- 不调用 `speak()`，不广播任何 delta
- 前端 `isStreaming` 保持 false
- 输入框保持可输入——符合预期

### 5.4 Agent 回复只有 tool_use 没有 text

- `content_block_delta` 数量为 0
- `content` 为空字符串
- 直接返回，不广播任何 delta，也不发送 `message`
- 前端无反应——符合预期

### 5.5 用户在 Agent 回复时发送第二条消息

- 输入框可用，用户可输入并发送
- 第二条消息通过 POST 发送，走正常的 `postMessage()` 流程
- 第一条 Agent 回复的 delta 流继续到达
- `MessageList` 中：
  - 用户第二条消息立即渲染（通过 `message` 事件）
  - 第一条 Agent 回复继续打字机渲染（通过 `content_delta` 事件）
- 两条消息互不干扰

### 5.6 断线发生在流式回复期间

- SSE 断开，前端不再收到新的 `content_delta`
- 已收到的 delta 已渲染为打字机临时消息
- 重连后：
  - 发送 `last_message_id`，拉取完整消息
  - 收到 `type: 'message'` 的完整 Agent 回复
  - `handleMessage` 检测到 `senderType === 'agent'`，重置 `isStreaming`
  - 打字机临时消息被完整消息替代
- 用户看到的是完整消息，可能跳过了中间过程——可接受

---

## 六、遗留代码处理

| 代码 | 处理 | 原因 |
|------|------|------|
| `content_block_delta` 类型定义 | 保留 | Anthropic SDK 原生事件类型，服务端 Agent 内部仍在使用 |
| `content_block_start` / `tool_result` 处理 | 保留 | `useRoom` hook 仍处理这些事件（展示工具执行过程） |
| `lastMessageIdRef` | 保留 | 仍用于 `message` 事件去重和重连拉取 |
| `MessageList` 的 `isStreaming` + `streamingContent` 渲染 | 保留 | 打字机效果的核心渲染逻辑 |
| `InputArea` 的 `onAbort` / `isStreaming` | 删除 | 不再有停止需求 |
| `RoomContainer` 的 `isSending` | 删除 | 发送不需要状态跟踪 |
| `RoomContainer` 的 `disconnect` | 从 handleAbort 移除，但保留 hook 返回值 | `useRoom` 返回的 `disconnect` 仍可用于组件卸载清理 |

---

## 七、改造范围总结

| 文件 | 改动 | 行数 |
|------|------|------|
| `src/room.ts` | `handleAgentSpeak()` + 新增 `broadcastEvent()` | ~30 行 |
| `webui/src/types.ts` | 新增 `'content_delta'` 和 `ContentDeltaEvent` | ~10 行 |
| `webui/src/hooks/useRoom.ts` | 新增 `content_delta` case | ~8 行 |
| `webui/src/components/RoomContainer.tsx` | 删除 `isSending`，简化 `handleSend`，改造 `handleDelta`/`handleMessage`，删除 `onAbort` | ~20 行 |
| `webui/src/components/InputArea.tsx` | 删除 `onAbort`/`isStreaming` props，移除 disabled，删除 Stop 按钮 | ~15 行 |

**总改动量：5 个文件，约 80 行代码。** 零配置变更，零依赖变更。

---

## 八、一句话总结

**Agent 调用 `speak()` 时，后端实时广播 `content_delta` 事件到 Room 的所有 SSE 连接；前端收到 delta 后逐字渲染打字机效果，收到完整 `message` 后关闭打字机并显示最终消息；发送永远是纯 POST，不触发任何 UI 状态变化。**
