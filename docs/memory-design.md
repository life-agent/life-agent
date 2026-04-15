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
  │       └── ...                    # 其他 session 相关文件
  └── memory/                        # 跨 Session 共享记忆（长期）
      ├── MEMORY.md                  # 共享记忆索引
      └── {topic}.md                 # 共享记忆内容
```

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
