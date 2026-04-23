---
name: Design Principles
description: Core design principles for software architecture and feature design
type: core
createdAt: 2026-04-22
---

# Design Principles

## Core Philosophy

### 1. 自顶向下说清楚
- 先讲整体，再讲局部
- 先讲目标，再讲实现
- 让听众先建立全局认知

### 2. 5W 原则（必要的部分都要说清楚）
- **What**：是什么
- **Why**：为什么需要
- **Where**：在哪里
- **Who & When**：谁来做、何时做
- **How**：怎么做

明显的部分可以省略，不要废话。

### 4. 追求最终方案的简单优美

**核心原则**：最终方案的简单优美优先于改造的复杂度。

- 为了最终方案的完美实现，不怕大刀阔斧的改造
- 不保留任何历史包袱，不为了向后兼容而妥协
- 中间过程可以复杂，但最终交付必须简洁优雅
- 宁可重写，也不要补丁摞补丁

---

## Application: Agent Initial Memory Design

### Example
**What**：Agent 的出厂配置人格

**Why**：
1. 确保 Agent 有稳定一致的人格基线
2. 核心人格独立存储，便于追溯变更
3. 强制区分"性格微调"和"经验学习"

**Where**：
- 存储：`~/.life/agents/{agentId}/identity.md`
- 内存：Agent 实例启动时读取

**Who & When**：
| 时机 | 写入者 | 说明 |
|------|--------|------|
| 初始化 | 开发者/用户 | AgentConfig 配置，自动生成 |
| 运行时 | Agent 自身 | 极少发生，记录修改原因 |

**How**：
- 加载顺序：Identity → Core Memories → 普通记忆
- 修改机制：普通记忆随时可改，初始记忆需专用接口
