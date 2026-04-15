# Auto-Compact 设计文档

## 核心原则

1. **自动触发** — Token 接近上限时自动压缩
2. **双重策略** — 优先 Session Memory，失败则用 LLM
3. **失败熔断** — 连续失败 3 次后停止
4. **状态恢复** — 压缩后恢复文件、技能等上下文

## 触发阈值

```typescript
const DEFAULT_COMPACT_THRESHOLD_PCT = 70

function getCompactThreshold(contextWindow: number, thresholdPct?: number): number {
  const pct = thresholdPct ?? DEFAULT_COMPACT_THRESHOLD_PCT
  return Math.floor(contextWindow * (pct / 100))
}
```

## 压缩流程

```
检查 token > threshold?
    ↓ 是
是否已熔断?
    ↓ 否
尝试 Session Memory 压缩
    ↓ 失败
调用 LLM 生成摘要
    ↓
创建边界标记 + 摘要消息
    ↓
恢复上下文 → 继续对话
```

## 双重策略

### 策略1: Session Memory

> 详见 [memory-design.md](./memory-design.md) — Session Memory 是独立的实时结构化笔记功能

条件：
- Session Memory 功能已启用
- `session-memory.md` 文件存在且非空
- 能找到上次摘要位置 (`lastSummarizedMessageId`)

保留计算：
- 从 `lastSummarizedMessageId` 之后开始
- 最少 10K token + 5 条文本消息
- 最多 40K token
- 不拆分 tool 对

### 策略2: LLM 摘要
Prompt 结构：
```
[禁止工具调用]
[分析指令]
[9章节模板：请求/技术/文件/错误/解决/消息/待办/当前/下一步]
[再次提醒]
```

输出处理：去除 `<analysis>` 块，保留 `<summary>` 内容

## 熔断机制

```typescript
if (consecutiveFailures >= 3) {
  return { wasCompacted: false }  // 停止尝试
}
```

## 压缩后恢复

1. 最近文件（最多5个，50K token）
2. 计划文件（如存在）
3. 计划模式状态
4. 已调用技能
5. 异步 Agent 状态
6. 工具/MCP 指令

## 消息结构

```
[边界标记] - 压缩类型、token数、工具列表
[摘要消息] - LLM生成的9章节摘要
[保留消息] - 最近消息（可选）
[附件] - 恢复的上下文
[Hooks] - Session Start 结果
```

## 与手动压缩区别

| 特性 | 自动压缩 | 手动压缩 |
|------|----------|----------|
| 触发 | Token超限 | 用户输入/compact |
| 追问 | 自动抑制 | 正常询问 |
| 指令 | 标准模板 | 支持自定义 |
| 失败处理 | 熔断保护 | 立即报错 |

## 错误处理

**Prompt Too Long 重试**：
- 识别最旧 API 轮次
- 丢弃后重试（最多3次）

## 实现细节

### History 存储处理

压缩只修改**内存中**的消息数组，不影响已写入的 history.jsonl：

```
压缩前内存: [Msg1, Msg2, Msg3, Msg4, Msg5, Msg6]
                    ↓ 压缩 (保留 Msg5, Msg6，摘要 Msg1-4)
压缩后内存: [Boundary, Summary, Msg5, Msg6]
                    ↓ 继续对话
           [Boundary, Summary, Msg5, Msg6, Msg7, Msg8...]
```

**history.jsonl 内容**：
```jsonl
{"role":"user","content":"Task"}           // Msg1
{"role":"assistant","content":"..."}       // Msg2 (被压缩)
{"role":"user","content":"..."}            // Msg3 (被压缩)
{"role":"assistant","content":"..."}       // Msg4 (被压缩)
{"role":"user","content":"..."}            // Msg5
{"role":"assistant","content":"..."}       // Msg6
{"type":"compact_boundary",...}              // 边界标记 (新写入)
{"role":"user","content":"[Summary]",...}  // 摘要消息 (新写入)
{"role":"user","content":"Next"}           // Msg7
```

**注意**：被压缩的原始消息（Msg1-4）仍保留在 history.jsonl 中，只是不再加载到内存。

### 恢复会话时的处理

加载 history.jsonl 时：
1. 如果遇到 `compact_boundary`，只保留边界后的消息
2. 忽略边界前的消息（已被摘要替代）
3. 保留消息通过 `lastSummarizedMessageId` 关联

### 其他实现细节

- 压缩前剥离图片（替换为 `[image]`）
- 过滤重复附件类型
- 使用 forked agent 复用 prompt cache
- 压缩后重新附加会话元数据
