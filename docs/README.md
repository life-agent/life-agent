# Life Agent 文档

## 快速导航

### 整体架构
- [DESIGN.md](./DESIGN.md) — 系统架构与路线图（中文）
- [PHASE2-DESIGN.md](./PHASE2-DESIGN.md) — Phase 2 多智能体设计

### 子系统设计

#### 核心子系统
- [subsystems/memory-design.md](./subsystems/memory-design.md) — 记忆系统（两级记忆、Session Memory、自动提取）
- [subsystems/compact-design.md](./subsystems/compact-design.md) — 上下文压缩系统（Auto-compact）
- [subsystems/mcp-design.md](./subsystems/mcp-design.md) — MCP（Model Context Protocol）支持
- [subsystems/identity-design.md](./subsystems/identity-design.md) — Agent 身份系统

#### Phase 2 多智能体
- [subsystems/phase2-room.md](./subsystems/phase2-room.md) — Room 房间系统
- [subsystems/phase2-agent.md](./subsystems/phase2-agent.md) — Agent 集成
- [subsystems/phase2-communication.md](./subsystems/phase2-communication.md) — 通信机制

#### WebUI
- [subsystems/true-streaming-design.md](./subsystems/true-streaming-design.md) — 真实流式传输
- [subsystems/typewriter-effect-redesign.md](./subsystems/typewriter-effect-redesign.md) — 打字机效果

## 文档约定

- 子系统设计文档位于 `subsystems/` 目录
- 文档使用简洁语言，突出重点设计决策
- 实现前需确认设计通过评审

## 当前实现状态

| 功能 | 状态 | 文档 |
|------|------|------|
| 基础 Agent SDK | ✅ 已实现 | DESIGN.md |
| 工具系统 | ✅ 已实现 | DESIGN.md |
| 会话持久化 | ✅ 已实现 | DESIGN.md |
| 记忆系统 | ✅ 已实现 | memory-design.md |
| 上下文压缩 | ✅ 已实现 | compact-design.md |
| MCP 支持 | ✅ 已实现 | mcp-design.md |
| 多智能体 Room | ✅ 已实现 | phase2-room.md |
| 流式传输 | ✅ 已实现 | true-streaming-design.md |
