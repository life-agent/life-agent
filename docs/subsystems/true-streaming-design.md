# 真正的实时流式设计文档

## 目标

实现 LLM 响应的**真正的实时流式**：边收边广播，而不是等收完再广播。

## 当前架构的问题

```
heartbeat ──► processSession() ──► for await (event of session.stream())
                                          │
                                          ▼
                                    events.push(event)  ← 只收集
                                          │
                                          ▼
                                    speak(sessionId, events)  ← 结束后才广播
                                          │
                                          ▼
                                    handleAgentSpeak(events)
                                          │
                                    遍历广播所有 delta
                                          │
                                    所有 delta 同时到达前端
```

**问题**：用户看到消息是"瞬间出现"的，没有逐字输入的感觉。

## 新架构设计

```
heartbeat ──► processSession() ──► session.stream()
                                          │
                                          ├── delta-1 ──► 立即广播
                                          │
                                          ├── delta-2 ──► 立即广播
                                          │
                                          ├── delta-3 ──► 立即广播
                                          │
                                          ...
                                          │
                                          └── 结束 ──► 保存完整消息
```

## 关键改动

### Room 新增流式 API

```typescript
class Room {
  // 开始一个新的消息流
  startMessageStream(senderId: string): string; // 返回 messageId

  // 实时广播一个 delta
  broadcastDelta(messageId: string, text: string): void;

  // 完成消息流
  completeMessageStream(messageId: string, fullContent: string): void;
}
```

### Agent 使用流式 API

```typescript
// Agent.processSession()
const messageId = room.startMessageStream(this.agentId);
const contentParts: string[] = [];

for await (const event of session.stream(...)) {
  if (event.type === 'content_block_delta' && event.delta?.text) {
    const text = event.delta.text;
    room.broadcastDelta(messageId, text);  // 立即广播！
    contentParts.push(text);               // 同时收集
  }
}

const fullContent = contentParts.join('');
room.completeMessageStream(messageId, fullContent);  // 结束
```

## 时序图

```
时间 ──►

LLM:          delta-1   delta-2   delta-3   ...   结束
              │         │         │               │
Room:         │         │         │               │
              ▼         ▼         ▼               ▼
          broadcast broadcast broadcast        save

前端:         你        好        ！              完整消息
              │         │         │               │
              ▼         ▼         ▼               ▼
          渲染"你"  渲染"你好" 渲染"你好！"     替换为完整消息
```

## SSE 事件时序

```
SSE: content_delta { messageId: "msg-1", delta: "你" }
SSE: content_delta { messageId: "msg-1", delta: "好" }
SSE: content_delta { messageId: "msg-1", delta: "！" }
...
SSE: message { id: "msg-1", content: "你好！...", ... }
SSE: message_stop { messageId: "msg-1" }
```

## 前端状态变化

| 时间 | 前端状态 |
|------|----------|
| 收到第一个 delta | `isStreaming=true`, `streamingContent="你"` |
| 收到后续 delta | `streamingContent += delta.text` |
| 收到完整 message | `isStreaming=false`, 用完整消息替换临时内容 |

## 改造文件

| 文件 | 改动 |
|------|------|
| `src/room.ts` | 删除 `handleAgentSpeak()`，新增 `startMessageStream()`、`broadcastDelta()`、`completeMessageStream()` |
| `src/room-types.ts` | 删除 `RoomAgent.speak` 回调，Agent 直接调用 Room 方法 |
| `src/agent.ts` | `processSession()` 改为边收边调用 Room 方法 |

## 错误处理

- **流中途出错**：已广播的 delta 保留，前端显示部分消息
- **Room 不存在**：静默丢弃（用户可能已离开房间）
- **SSE 连接断开**：用户重连后通过 `last_message_id` 拉取完整消息，看不到 delta 过程（可接受）

## 一句话总结

**Agent 在 LLM stream 中边收边广播每个 delta，Room 立即推送给所有 SSE 连接，实现真正的打字机效果。**
