# Phase 2 Agent 设计

## 核心变化：从同步到异步

| Phase 1 | Phase 2 |
|---------|---------|
| 收到消息 → 立刻发给 LLM → 等待回复 | 收到消息 → 存起来 → 定时检查 → 决定是否回复 |
| 被动回答 | 主动决策 |
| 一次一问一答 | 持续观察、自主判断 |

---

## Agent 的核心循环

Agent 处于运行状态，持续做三件事：

1. **感知**：定时读取自己的 Session，看有没有新消息
2. **思考**：把新消息发给 LLM，LLM 决定如何响应
3. **行动**：回复、调用工具、或选择沉默

**心跳间隔**：默认 10 秒检查一次 Session 是否有新消息。

**每个 Session 独立循环**：Agent 同时管理多个 Session（r1, r2, r3...），每个 Session 有自己的心跳循环，互不阻塞。

---

## 触发 LLM 的条件

心跳循环检查 Session 时，满足以下**任一条件**即发送给 LLM：

1. **有新消息**：Session 收到未处理的新消息
2. **N 分钟无新消息**：距离上次处理超过 N 分钟（如 5 分钟），主动检查是否需要发言

```
心跳循环（每 Session 独立）
    │
    ▼
检查条件
    ├── 有新消息 ──► 发给 LLM（被动回复）
    └── N 分钟无消息 ──► 发给 LLM（主动发言检查）
              │
              ▼
        LLM 决定：回复 / 主动发言 / 沉默
```

**Prompt 设计**：
```
当前情况（满足其一）：
- 收到新消息：[消息内容]
- N 分钟没有新消息，检查是否需要主动发言

你可以：
1. 回复消息
2. 主动发起话题
3. 保持沉默（直接结束，不生成内容）
```

---

## Session 状态控制

每个 Session 有独立状态，存储在 `meta.json`：

```json
{
  "status": "active" | "paused",
  "pausedAt": 1234567890,
  "reason": "user_paused"
}
```

### 状态说明

| 状态 | 行为 |
|-----|------|
| **active** | 正常心跳循环，处理消息 |
| **paused** | 心跳循环检查到状态为 paused，跳过处理，什么都不做 |

### 状态变更场景

- **群聊暂停**：Room 被管理员暂停，该 Room 内所有 Agent 的 Session 标记为 paused
- **Agent 被移除**：Agent 从 Room 参与者中移除，其 Session 标记为 paused
- **用户主动暂停**：用户针对某个 Agent 暂停互动

### 心跳循环检查

```
心跳循环（每 10 秒）
    │
    ▼
读取 Session meta.json
    │
    ▼
status === "paused"?
    │
    ├── 是 ──► 跳过，什么都不做
    └── 否 ──► 正常处理（检查新消息 / N 分钟无消息）
```

---

## Agent 的输入输出

Agent 只有两个对外接口：

### 输入：`listen(message, sessionId)`

Room 调用此方法通知 Agent 有新消息：

```
Room.broadcast(message, roomId)
       │
       ▼
agent.listen(message, sessionId)  // Room 调用，sessionId = roomId
       │
       ▼
Agent 写入自己的 Session(sessionId)  // 保存起来，不立即处理
       │
       ▼
等待该 Session 的心跳循环处理
```

**Agent 不感知 Room 的存在**，只知道"有人告诉我有新消息"和"这个消息属于哪个 Session"。

### 输出：`speak(sessionId, events)`

Agent 想说的时候，调用构造时传入的 `speak` 回调，**必须带上 sessionId**：

```
Session 心跳触发
       │
       ▼
调用 QueryEngine
       │
       ▼
生成 SSEEvent[]           // 包含 content_delta 和 message_stop
       │
       ▼
this.speak(sessionId, events)  // 想说的时候调用，带上 sessionId
       │
       ▼
Room 根据 sessionId（即 roomId）广播给该房间的所有人
```

**为什么需要 sessionId**：Agent 同时管理多个 Session（r1, r2, r3），必须明确这条消息来自/发往哪个 Session。

**事件格式**：Phase 1 和 Phase 2 保持一致，都是 `SSEEvent` 数组：
- `content_delta`: 打字机效果
- `tool_use`/`tool_result`: 工具调用
- `message_stop`: 结束标记

### 沉默机制

如果 LLM 决定不回复，QueryEngine 只返回 `{ type: 'message_stop' }`，**没有 `content_delta`**：

```
调用 QueryEngine
       │
       ▼
LLM 决定：沉默
       │
       ▼
返回 [{ type: 'message_stop' }]   // 只有结束，没有内容
       │
       ▼
Agent 检查：没有 content_delta？
       │
       是 ──► 不调用 speak()   // 沉默
       │
       否 ──► 调用 speak(roomId, events)  // 有回复
```

---

## 消息处理流程

Phase 2 是**外层每个 Session 一个循环**，内层**保持 Phase 1 的小循环**不变。

### Session 心跳循环（外层）

```
每 Session 独立，每 10 秒一次
       │
       ▼
检查 Session meta.json 状态
       │
       ▼
status === "paused"?
       │
       ├── 是 ──► 跳过
       └── 否 ──► 检查触发条件
                     │
                     ├── 有新消息 ──► 调用 QueryEngine
                     └── N 分钟无消息 ──► 调用 QueryEngine
```

### QueryEngine 处理（内层，不变）

QueryEngine 内部保持原有机制：

```
while (true)
  调用 LLM
  if LLM 要调用工具:
    执行工具
    工具结果加入上下文
    continue 继续循环
  else:
    生成最终回复
    break 跳出循环
end
```

### 完整流程

```
Session 心跳（每10秒）
    │
    ▼
status === "active"?
    │
    └── 是 ────► 满足触发条件？
                     │
                     └── 是 ────► 调用 QueryEngine.submit()
                                          │
                                          ▼
                                     ┌───────────────┐
                                     │  小循环       │◄── 工具调用循环
                                     │  （不变）      │
                                     └───────────────┘
                                          │
                                          ▼
                                     生成 message_stop
                                          │
                                          ▼
                                     触发记忆提取
                                          │
                                          ▼
                                     有 content_delta?
                                          │
                                          ├── 是 ──► speak(sessionId, events)
                                          └── 否 ──► 沉默
```

**关键点**：Phase 2 只增加外层调度，不改变 QueryEngine 内部机制。压缩、记忆、工具调用循环都保持原样。

### LLM 的决策选项

| 选项 | 说明 | 结果 |
|-----|------|------|
| **回复** | 生成文字回复 | 写入 Room 历史，广播给所有人 |
| **沉默** | 选择不说话 | 只在自己的 Session 里记录"已读"，无外部影响 |
| **工具调用** | 查资料、执行操作 | 工具结果可继续处理，最终可能回复或沉默 |
| **主动发言** | 无人提问，自己想说 | 基于自我认知判断时机，写入 Room 历史 |

---

## 感知 → 判断 → 行动 循环

Agent 的定时任务本质上是一个循环：

### 感知（Perceive）

- 读取 Session 里未处理的消息
- 结合自我认知（我是谁、职责是什么）
- 结合记忆（之前聊过什么、上下文是什么）

### 判断（Decide）

- 这条消息与我有关吗？
- 我需要回复吗？现在回复还是再等等？
- 回复的话，说什么？

### 行动（Act）

- 生成回复内容
- 或选择沉默（记录思考过程但不发出）
- 或调用工具获取更多信息

---

## 主动发言

Agent 不只在被问时才说话，也可以在判断需要时主动发言：

### 触发条件

- **话题相关**：群里讨论的问题在我的职责范围内
- **时机合适**：沉默了一段时间，该给反馈了
- **N 分钟无新消息**：心跳循环触发主动检查

### 主动流程

```
Agent 自我认知："我是技术负责人，把控代码质量"
         │
         ▼
感知：Room 里讨论 API 设计，5 分钟没有新消息
         │
         ▼
判断：这个话题我负责，该给建议了
         │
         ▼
行动：speak(sessionId, events) 主动发言
         │
         ▼
Room 广播："建议用 RESTful，避免自定义协议"
```

---

## 与 Phase 1 的兼容

| 兼容点 | 说明 |
|-------|------|
| Session 存储 | 复用现有的 history.jsonl 格式 |
| QueryEngine | 复用 LLM 调用、工具执行、流式输出 |
| SSE 事件 | 输出格式保持不变，支持打字机效果 |
| 压缩功能 | 保持不变，自动压缩历史消息 |
| 记忆系统 | 保持不变，自动提取和注入记忆 |
| 配置方式 | 同样的 AgentConfig，增加心跳间隔参数 |

| 新增点 | 说明 |
|-------|------|
| Session 状态 | meta.json 存储 active/paused 状态 |
| 每个 Session 独立循环 | 多个 Session 并行，互不阻塞 |
| 双重触发条件 | 有新消息 或 N 分钟无消息都触发 |
| 输入回调 | Agent 增加 `listen()` 方法接收消息 |
| 输出回调 | Agent 通过 `speak(roomId, events)` 发出事件 |
| 决策逻辑 | LLM Prompt 增加"是否回复"和"主动发言"判断 |

---

## 一句话总结

**Phase 2 的 Agent 是"活"的：每个 Session 独立心跳，被动回复或主动发言，自主判断是否回应。**
