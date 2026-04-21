# Phase 2 房间设计

## 核心概念

一个**房间**是多人多 Agent 的协作空间。单聊是两个人的房间，群聊是多个参与者的房间。

```
房间（Room）
├── 客观历史（所有人看到的聊天记录）
├── 参与者列表（用户 + Agent）
└── 每个 Agent 的独立 Session（各自视角）
```

---

## 两层数据

### Room 历史（客观层）

- 记录房间里发生的所有事情，按时间顺序排列
- 用于页面展示，用户打开房间看到的是这份记录
- 消息一旦写入就不修改，只追加
- 包含：谁说了什么、什么时候说的

### Agent Session（主观层）

- 每个 Agent 在每个 Room 里有一个独立的 Session
- Session ID 就是 Room ID，表示这是该 Agent 在这个房间里的视角
- Agent 从自己的 Session 里读取消息，生成回复
- 不同 Agent 的 Session 内容可以不同（Agent A 可以选择忽略 Agent B 的闲聊）
- Agent 的回复写入 Room 历史，同时进入其他 Agent 的 Session

---

## 消息流转

### 用户发送消息

1. 用户输入内容，点击发送
2. 消息写入 Room 历史
3. 消息广播给所有在线用户（实时推送到浏览器）
4. 消息写入每个 Agent 的 Session
5. 各 Agent 独立处理，决定是否回复

### Agent 回复消息

1. Agent 从自己的 Session 读取新消息
2. Agent 生成回复（可能包含内部思考）
3. 回复写入 Room 历史
4. 回复广播给所有在线用户
5. 回复写入其他 Agent 的 Session（供它们后续处理）

### Agent 主动说话

1. Agent 内部决策"我要发言"
2. 直接写入 Room 历史
3. 广播给所有在线用户
4. 写入其他 Agent 的 Session

---

## 关键规则

### 消息不丢

- SSE 连接可能断，但 Room 历史一直在
- 用户重连时，从 Room 历史拉取"上次看到哪条之后的新消息"
- 每个消息有全局唯一 ID，客户端用 ID 去重

### 消息不乱序

- Room 历史按时间顺序存储
- 广播时按 Room 历史顺序推送
- 客户端按消息时间戳排序显示

### Agent 可静默

- Agent 收到消息，可以选择回复，也可以选择沉默
- 沉默时不产生新消息，Room 历史不变，其他 Agent 无感知
- 只有 Agent 自己的 Session 记录了"我见过这条消息"

### 视角隔离

- Room 历史是"大家看到的"
- Agent Session 是"我自己记得的"
- Agent 可以过滤：某些消息不进入自己的 Session（比如闲聊）
- Agent 可以补充：在 Session 里记录自己的思考过程（不展示给用户）

---

## Session 状态控制

每个 Agent 的 Session 有独立状态，由 Room 控制：

### 状态存储

Session 目录下的 `meta.json`：

```json
{
  "status": "active" | "paused",
  "pausedAt": 1234567890,
  "reason": "room_paused"
}
```

### 状态变更场景

| 场景 | 操作 | 影响 |
|-----|------|------|
| **Room 暂停** | 管理员暂停 Room | 该 Room 内**所有 Agent**的 Session 标记为 paused |
| **Agent 被移除** | 从 Room 参与者中移除 Agent | 该 Agent 的 Session 标记为 paused |
| **Room 恢复** | 管理员恢复 Room | 该 Room 内所有 paused Session 恢复为 active |
| **Agent 重新加入** | Agent 再次加入 Room | Session 恢复为 active |

### Agent 行为

```
Session 心跳循环（每 10 秒）
    │
    ▼
读取 meta.json
    │
    ▼
status === "paused"?
    │
    ├── 是 ──► 跳过，什么都不做
    └── 否 ──► 正常处理（检查新消息 / N 分钟无消息）
```

**paused 状态下**：
- Room 的新消息**仍然写入** Agent 的 Session（客观记录，不丢消息）
- Agent**不处理**这些消息（心跳跳过）
- Session 恢复 active 后，从暂停点继续处理积压消息

---

## 并发处理

多个 Agent 同时回复、多个用户同时发消息，**按到达顺序依次写入**，不特殊处理冲突。和群聊里多人同时发消息一样，先到先写，时间戳定序。

---

## Room 与 Agent 的交互

### Room 发送消息给 Agent

```
Room 收到新消息
    │
    ├──► 写入 Room 的 history.jsonl
    │
    ├──► 广播给在线用户（SSE）
    │
    └──► 调用 Agent.listen(message, sessionId)
              │
              ▼
         Agent 写入自己的 Session（不管状态，只存储）
         （Agent 不感知 Room 的存在，只认 sessionId）
```

**为什么不管状态都存储**：保证消息不丢，paused 只是不处理，不是不收消息。

### Agent 发送消息给 Room

```
Session 心跳触发
    │
    ▼
Agent 调用 QueryEngine 生成回复
    │
    ▼
有 content_delta？
    │
    ├── 否 ──► 沉默，结束
    └── 是 ──► Agent.speak(sessionId, events)
                    │
                    ▼
              Room 根据 sessionId（即 roomId）找到对应房间
                    │
                    ▼
              写入 Room history.jsonl
                    │
                    ├──► 广播给在线用户（SSE）
                    └──► 调用其他 Agent.listen()
```

**Room 负责映射**：sessionId 就是 roomId，Room 收到 speak(sessionId) 就知道要广播到哪个房间。

**Agent 不感知 Room**：Agent 只认 sessionId，Room 负责 sessionId → room 的映射。

### 存储职责分离

| 存储 | 路径 | 说明 |
|-----|------|------|
| Room 历史 | `rooms/{roomId}/history.jsonl` | 客观记录，页面显示用 |
| Agent Session | `agents/{agentId}/sessions/{roomId}/` | Agent 主观视角，含 meta.json 状态 |

互不干扰，各管各的。

---

## 存储结构示例

```
~/.life/
├── rooms/                          # Room 层（客观历史）
│   └── r123/                       # 房间 r123
│       ├── history.jsonl           # 房间完整消息历史（页面显示用）
│       ├── space/                  # 房间共享文件
│       └── meta.json               # 房间元数据（状态、参与者列表等）
│
└── agents/                         # Agent 层（各自视角）
    ├── a1/                         # Agent a1
    │   ├── memory/                 # Agent 跨会话记忆
    │   └── sessions/
    │       └── r123/               # a1 在房间 r123 的 Session
    │           ├── history.jsonl   # a1 视角的消息历史
    │           ├── history_llm.jsonl
    │           ├── memory/         # Session 级记忆
    │           ├── session-memory.md
    │           └── meta.json       # Session 状态（active/paused）
    │       └── r456/               # a1 在房间 r456 的 Session
    │
    └── a2/                         # Agent a2
        ├── memory/
        └── sessions/
            └── r123/               # a2 在房间 r123 的 Session
                ├── history.jsonl
                ├── history_llm.jsonl
                ├── memory/
                ├── session-memory.md
                └── meta.json       # Session 状态
            └── r789/               # a2 在房间 r789 的 Session
```

**关键点**：
- Room 历史一份，存在 `rooms/{roomId}/`
- 每个 Agent 在每个 Room 有自己的 Session，存在 `agents/{agentId}/sessions/{roomId}/`
- Session 含 `meta.json` 控制 active/paused 状态
- Session ID = Room ID，但每个 Agent 独立存储、独立控制

| Phase 1 | Phase 2 |
|---------|---------|
| 一个 Session 就是全部 | Session 只是 Agent 的视角，有独立状态 |
| 用户直接和 Session 交互 | 用户和 Room 交互，Room 驱动 Session |
| 单聊（1 用户 + 1 Agent） | 群聊（N 用户 + M Agent） |
| Session 存储即显示 | Room 存储负责显示，Session 负责 Agent 处理 |

Phase 1 的代码不用改，只是多包了一层 Room 来协调多个 Session，每个 Session 可独立暂停/恢复。

---

## 一句话总结

**Room 是舞台，记录所有对话；Agent Session 是后台，各自决定说什么。消息产生时广播四方，各 Agent 独立处理，互不阻塞。**
