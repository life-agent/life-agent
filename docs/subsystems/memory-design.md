# Memory 设计文档

## 核心原则

1. **Agent 隔离** — 每个 Agent 拥有独立的 memory，跨 Agent 不共享
2. **两级记忆** — 同一个 Agent 内部区分：
   - **共享记忆**：Agent 身份、偏好、对他人的认知等（所有 Session 可见）
   - **独享记忆**：特定 Session 的保密信息、项目相关内容（仅该 Session 可见）
3. **Agent 自决** — Agent 自己决定每条记忆的可见级别（通过 LLM 自动提取时判断）

## 目录结构

```
~/.life/agents/{agentId}/
  ├── sessions/                      # 按 Session 隔离
  │   └── {sessionId}/
  │       ├── history.jsonl          # 原始对话历史
  │       ├── history_llm.jsonl      # LLM 格式对话历史
  │       ├── memory/                # Session 独享记忆（长期）
  │       │   ├── MEMORY.md          # 该 session 的独享记忆索引
  │       │   └── {topic}.md         # 独享记忆内容
  │       └── session-memory.md      # Session Memory（实时结构化笔记）
  └── memory/                        # 跨 Session 共享记忆（长期）
      ├── MEMORY.md                  # 共享记忆索引
      └── {topic}.md                 # 共享记忆内容
```

## Session Memory（实时结构化笔记）

独立于两级记忆系统，用于实时维护当前会话状态的 Markdown 文件。

### 模板结构

```markdown
# Session Title
_简短的5-10字描述性标题_

# Current State
_当前正在进行的工作、待办任务、下一步_

# Task specification
_用户要求做什么、设计决策、背景信息_

# Files and Functions
_重要文件、内容摘要、相关原因_

# Workflow
_常用命令、执行顺序、输出解读_

# Errors & Corrections
_遇到的错误、修复方法、用户纠正的内容_

# Codebase and System Documentation
_重要系统组件、工作原理_

# Learnings
_有效的方法、需要避免的方法_

# Key results
_用户要求的具体输出结果（表格、答案等）_

# Worklog
_操作日志，每步的简要记录_
```

### 更新机制

```
每次对话结束后（异步）
    ↓
调用 LLM 读取当前笔记 + 新对话
    ↓
使用 Edit 工具更新各章节
    ↓
保存到 session-memory.md
```

### 用途

1. **Auto Compact** — 压缩时直接读取作为摘要，无需额外 LLM 调用
2. **Away Summary** — 用户返回时生成"离开期间"摘要
3. **Skill 生成** — 将当前会话转换为可复用技能

### 配置

- 默认最大 12K tokens
- 单章节最大 2K tokens
- 支持自定义模板和提示词

## 写入机制

每次对话结束后，MemoryExtractor 分析对话，LLM 判断每条记忆的 `scope`：
- `scope: shared` → 写入 `~/.life/agents/{agentId}/memory/`（所有 Session 可见）
- `scope: session` → 写入 `~/.life/agents/{agentId}/sessions/{sessionId}/memory/`（仅该 Session 可见）

## 读取机制

注入 System Prompt 时：
1. 加载共享记忆（`~/.life/agents/{agentId}/memory/MEMORY.md`）
2. 加载当前 Session 的独享记忆（`~/.life/agents/{agentId}/sessions/{sessionId}/memory/MEMORY.md`）
3. 在 `<memory>` 块中标注每条记忆的来源 scope
4. 同时注入当前 Session ID，让 LLM 知晓自身身份
