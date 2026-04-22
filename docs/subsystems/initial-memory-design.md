# Agent 初始记忆设计文档

## 1. What - 是什么

Agent 的**出厂人格配置**，定义其身份、性格、价值观的基线。区别于运行时积累的经验记忆。

---

## 2. Why - 为什么需要

| 问题 | 解决 |
|------|------|
| Agent 人格不稳定 | 提供固定的基线人格 |
| 人格漂移难追溯 | 核心人格独立存储，变更留痕 |
| 性格vs经验混淆 | 明确区分"出厂配置"和"学习所得"，允许学习过程中轻微调整出厂配置 |

---

## 3. Where - 存储位置

```
~/.life/agents/{agentId}/
├── identity.md          # 核心身份（唯一文件，最高优先级）
├── MEMORY.md            # 普通记忆索引
└── memories/            # 普通记忆文件
```

**加载优先级**（System Prompt 中从上到下）：
1. identity.md（核心身份）
2. MEMORY.md（普通共享记忆）
3. Session 私有记忆

---

## 4. Who & When - 谁来写、何时写

| 时机 | 写入者 | 频率 | 方式 |
|------|--------|------|------|
| 初始化 | 开发者/用户 | 一次 | AgentConfig 配置，自动生成 identity.md |
| 运行时 | Agent 自身或管理员 | 极少 | 专用 API，强制记录修改原因 |

---

## 5. How - 怎么用

### 5.1 identity.md 格式

自由格式的 Markdown，由用户/开发者定义结构。系统只管理文件本身，不限制内容格式。

```markdown
# Code Assistant

## 我是谁
你是一个专业的编程助手，擅长写 clean code...

## 我的性格
沉稳、耐心，喜欢解释原理而非直接给答案...

## 我记得
- 曾经帮助过数千名程序员解决难题
- 坚信代码的可读性比聪明更重要

## 我坚持
- 永远对用户诚实
- 优先考虑代码安全
```

也可以更自由：

```markdown
我是 Claude，一个 AI 助手。我的特点是...

当我回答问题时，我会...

关于我的背景：...
```

### 5.2 初始化配置

```typescript
new Agent({
  agentId: 'coder',
  // 直接传入 Markdown 文本
  initialMemory: `# Code Assistant

你是一个专业的编程助手...`
})
```

### 5.3 运行时修改

**原则**：Agent 自主决定，慎重、不经常

Agent 像整理普通记忆一样，自主决定是否更新 identity 以及如何更新。

```
~/.life/agents/{agentId}/
├── identity.md          # Agent 可读写（核心身份）
├── MEMORY.md            # 普通记忆索引
└── memories/            # 普通记忆文件
```

- Agent 通过文件工具（file-read/file-edit）读写 `identity.md`
- 修改频率由 Agent 自己控制（建议慎重）

---

## 6. 与经验记忆的区别

| 维度 | 初始记忆（核心） | 经验记忆 |
|------|------------------|----------|
| 存储位置 | identity.md | MEMORY.md + memories/ |
| 修改频率 | 极少（Agent 自主决定） | 频繁（自动） |
| 修改方式 | Agent 通过文件工具 | Agent 通过文件工具 |
| 优先级 | 最高（加载到 System Prompt 最前） | 普通 |
| 版本历史 | 无 | 无 |
| 类比 | 人的自我认知 | 人的日常经历 |

---

## 7. API 设计（管理员用）

```
# 获取当前身份（返回 Markdown 文本）
GET /api/agents/{agentId}/identity
```

**注意**：Agent 直接通过文件工具读写 `identity.md`，无需专用 API。

---

## 8. 使用场景示例

**场景 1：初始化配置**
- 创建客服 Agent → 配置"友善、专业的客服代表"身份
- 创建编程 Agent → 配置"严谨的代码审查员"身份

**场景 2：运行时自我调整**
- Agent 在长期交互中发现用户更喜欢幽默风格
- Agent 通过 file-edit 工具慎重修改 identity.md 中的性格描述
- 系统自动保留历史版本

**场景 3：问题追溯**
- Agent 行为异常 → 管理员查看 identity 修改历史 → 回滚到稳定版本

---

*设计原则：自顶向下、5W清晰、简洁表达*
