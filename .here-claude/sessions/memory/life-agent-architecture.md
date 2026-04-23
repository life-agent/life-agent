---
name: Life Agent Core Architecture
description: Life Agent 区别于传统 Agent 的核心设计机制
type: project
---

## 核心原则：Heartbeat 批量处理机制

### 消息处理流程

```
外部消息(用户/其他Agent) ──► Agent.listen() ──► pendingInputs 队列
                                                        │
                                                   heartbeat (10s 间隔)
                                                        │
                                                        ▼
                                              批量处理 pendingInputs
                                                        │
                                                        ▼
                                              调用 LLM.stream()
                                                        │
                                               ┌────────┴────────┐
                                               ▼                 ▼
                                          边收边广播          收集完整内容
                                          (实时 delta)        (完整消息)
                                               │                 │
                                               ▼                 ▼
                                         content_delta      postMessage
                                              ...            (保存历史)
                                               │
                                               ▼
                                          message_stop
```

### 关键约束

1. **消息必须先入队，等待 heartbeat**
   - 禁止在 `listen()` 中立即处理消息
   - 所有外部输入进入 `pendingInputs` 队列
   - `heartbeat` 是唯一的处理触发点

2. **LLM 响应可以边收边广播**
   - 一旦开始调用 LLM，可以实时广播 delta
   - 不需要等完整响应再发送给前端

3. **为什么要这样设计？**
   - 模拟人类的"阅读-思考-回复"节奏
   - 支持多消息聚合（用户连续发多条，Agent 一次性回复）
   - 避免 Agent 过度反应，保持冷静

### 常见错误

❌ 错误：在 `listen()` 中直接处理消息（传统 Agent 做法）
```typescript
listen(message) {
  // ❌ 立即回复，没有等待
  this.reply(message.content);
}
```

✅ 正确：入队等待 heartbeat
```typescript
listen(message) {
  // ✅ 只是入队，不处理
  this.pendingInputs.push(message);
}

heartbeat() {
  // ✅ 批量处理
  if (this.pendingInputs.length > 0) {
    this.processSession();
  }
}
```

### 相关文件

- `src/agent.ts` - `listen()`, `heartbeat()`, `processSession()`
- `src/session.ts` - `pendingInputs` 队列
