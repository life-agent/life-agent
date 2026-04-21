# Phase 2 通信机制设计

## 目标

支持两种场景：
1. **用户说话** → Agent 流式回答（打字机效果）
2. **Agent 主动说话** → 用户收到推送
3. **其他人说话** → 当前用户收到推送（群聊场景）

## 核心机制

### 1. SSE 连接（服务端 → 客户端）

```
┌─────────────┐                    ┌─────────────┐
│   浏览器     │  ◄──────────────   │   服务端     │
│  (聊天窗口)  │     SSE 连接       │  (Session)  │
└─────────────┘                    └─────────────┘
       │                                  │
       │  ① 页面打开时建立 SSE 连接       │
       │  ② 连接中断时自动重连            │
       │  ③ 始终维持唯一连接              │
       │◄──────── ④ 服务端推送消息 ──────►│
```

**规则：**
- 在一个聊天窗口，**任意时刻总是维持着一个且唯一一个**与服务端的 SSE 连接
- 该连接用于从服务端**接收所有消息**
- 连接中断时**自动重连**，重连后继续接收后续消息

### 2. 用户发送（客户端 → 服务端）

```
用户输入 ──► POST /api/sessions/{sessionId}/messages
              │
              ▼
         服务端接收消息
              │
              ▼
         广播给所有 SSE 订阅者
```

**规则：**
- 真人在聊天窗口输入消息并点击发送，通过 `POST /messages` 发送
- 消息进入 Session 后，**广播给该 Session 的所有 SSE 订阅者**

### 3. 消息广播（服务端 → 所有客户端）

```
                      ┌─────────────┐
         ┌───────────►│  用户 A 窗口  │◄── SSE
         │            └─────────────┘
         │
┌────────┴────┐       ┌─────────────┐
│   Session   │──────►│  用户 B 窗口  │◄── SSE
│  (服务端)   │       └─────────────┘
└────────┬────┘       ┌─────────────┐
         │            │  Agent 主动  │◄── SSE
         └───────────►│  推送消息    │
                      └─────────────┘
```

**规则：**
- 在 Session 中，**任何消息**（Agent 主动/被动发送、其他人发送）都广播给**所有订阅该 Session 的 SSE 连接**
- 每个聊天窗口都能收到完整的消息流

## 消息可靠性保证

### 消息唯一 ID

```typescript
interface Message {
  id: string;           // 全局唯一消息 ID (uuid)
  sessionId: string;    // 所属 Session
  senderId: string;     // 发送者 ID
  senderType: 'user' | 'agent' | 'system';
  content: string;
  createdAt: number;    // 时间戳
  parentId?: string;    // 回复哪条消息（可选）
}
```

### 可靠性机制

| 问题 | 解决方案 |
|-----|---------|
| **消息遗漏** | 客户端记录最后收到的 `messageId`，重连时发送 `lastMessageId`，服务端返回此后的所有消息 |
| **消息重复** | 客户端用 `messageId` 去重（Set 存储已收消息 ID） |
| **消息乱序** | 消息带 `createdAt` 时间戳，客户端按需排序；关键消息链用 `parentId` 关联 |

### 重连拉取流程

```
SSE 断开
   │
   ▼
自动重连
   │
   ▼
POST /api/sessions/{sessionId}/messages/after
  Body: { lastMessageId: "msg-xxx" }
   │
   ▼
返回该消息之后的所有消息（含离线期间的消息）
   │
   ▼
恢复 SSE 监听新消息
```

## 完整流程示例

### 场景 1：用户发送，Agent 流式回复

```
┌─────────┐                              ┌─────────┐
│  用户   │ ──POST /messages───────────► │ 服务端  │
│  窗口   │   "你好"                      │         │
│         │                              │         │
│         │ ◄────SSE: message_ack────────│ 保存消息 │
│         │      { id: "msg-001" }       │ 广播消息 │
│         │                              │         │
│         │ ◄────SSE: content_delta─────│ Agent  │
│         │      "你"                    │ 流式回答 │
│         │ ◄────SSE: content_delta─────│         │
│         │      "好"                    │         │
│         │ ◄────SSE: message_stop──────│         │
└─────────┘                              └─────────┘
```

### 场景 2：Agent 主动说话

```
┌─────────┐                              ┌─────────┐
│  用户   │                              │ 服务端  │
│  窗口   │ ◄────SSE: message────────────│ Agent  │
│         │      { id: "msg-005",        │ 主动推送 │
│         │        sender: "agent-1",    │         │
│         │        content: "该开会了" }  │         │
│         │                              │         │
│         │ ◄────SSE: content_delta─────│ 打字机  │
│         │      "该"                    │ 效果    │
│         │ ◄────SSE: content_delta─────│         │
│         │      "开"                    │         │
└─────────┘                              └─────────┘
```

### 场景 3：SSE 断线重连

```
┌─────────┐                              ┌─────────┐
│  用户   │ ◄────SSE: msg-001───────────│         │
│  窗口   │ ◄────SSE: msg-002───────────│         │
│         │                              │         │
│         │     💥 网络中断               │         │
│         │                              │         │
│         │ ──POST /messages/after─────►│         │
│         │   { lastMessageId: "msg-002"}│         │
│         │                              │         │
│         │ ◄────[msg-003, msg-004]─────│ 离线消息 │
│         │                              │         │
│         │ ◄────SSE: msg-005───────────│ 恢复监听 │
└─────────┘                              └─────────┘
```

## SSE 事件类型

```typescript
type SSEEvent =
  // 消息确认（用户发送的消息已保存）
  | { type: 'message_ack'; messageId: string; timestamp: number }
  // 新消息（来自其他用户或 Agent 主动推送）
  | { type: 'message'; message: Message }
  // 流式内容（打字机效果）
  | { type: 'content_delta'; messageId: string; delta: string }
  // 流式结束
  | { type: 'message_stop'; messageId: string }
  // 错误
  | { type: 'error'; code: string; message: string };
```

## API 设计

```
GET  /api/sessions/{sessionId}/events          # SSE 连接（接收消息）
POST /api/sessions/{sessionId}/messages        # 发送消息
POST /api/sessions/{sessionId}/messages/after  # 拉取某消息之后的所有消息
GET  /api/sessions/{sessionId}/messages        # 获取历史消息（分页）
```

## 一句话总结

**SSE 始终连接接收全量消息流，POST 发送消息，服务端广播保证所有窗口同步，消息 ID + 重连拉取保证不丢、不重、不乱序。**
