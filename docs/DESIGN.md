# Life Agent 设计文档

## 0. 愿景：什么是 Life-long AI Agent

### 0.1 与传统 Agent 的区别

传统 LLM Agent 的工作模式：
```
用户提问 → Agent 思考 → 调用工具 → 返回答案 → 进入休眠
```
这是一个**被动响应**的循环，Agent 只有在被唤醒时才会工作，回答完就"睡着"了。

**Life Agent** 的工作模式：
```
持续运行，永不休眠
    ↓
自主感知：决定"看什么"
    ↓
自主决策：决定"做什么"
    ↓
自主交互：决定"何时回应、如何回应"
    ↓
持续学习和进化
```

### 0.2 Life Agent 的特征

1. **永续运行**：像人一样 24/7 活着，不会"休眠"
2. **自主决策**：自己决定该做什么，而不是等待指令
3. **多身份角色**：在不同群里可以是不同的角色（专家、助手、朋友）
4. **个性与灵魂**：有自己的性格、偏好、记忆和情感
5. **会做梦**：可以在"睡眠"期间整理记忆、学习新知识、模拟场景
6. **社交能力**：像真人一样在群里互动，知道什么时候该说什么

### 0.3 类比理解

| 维度 | 传统 Agent | Life Agent |
|------|-----------|------------|
| 状态 | 休眠/唤醒 | 始终活着 |
| 触发 | 用户指令 | 自主 + 用户触发 |
| 记忆 | 短期会话 | 终身学习 |
| 交互 | 问答模式 | 社交模式 |
| 身份 | 单一角色 | 多角色切换 |

### 0.4 开发阶段

**Phase 1（当前）**：基础 Agent SDK
- 实现核心循环：消息 → LLM → 工具 → 响应
- 提供 WebUI 调试界面
- 这是 Life Agent 的"身体"和"神经系统"

**Phase 2+（后续）**：Life Agent 特有功能
- 自主感知系统（决定看什么）
- 自主决策引擎（决定做什么）
- 社交交互层（群聊集成）
- 记忆与梦境系统（终身学习）
- 个性与灵魂模块（性格养成）

---

## 1. 项目概述

### 1.1 这是什么

Life Agent 是一个**终身运行的 AI Agent 开发框架**。

当前阶段（Phase 1），它是一个基于 Node.js 的 LLM Agent SDK，内置 WebUI，用于开发和调试智能代理应用。开发者可以通过简单的 API 创建具有工具调用能力的 AI Agent，并自动获得一个可视化的调试界面。

未来阶段（Phase 2+），它将演进为一个真正的 Life-long Agent 平台，支持永续运行、自主决策、多角色社交等高级特性。

### 1.2 为什么要做

现有的 LLM Agent 开发面临几个问题：

1. **调试困难**：Agent 的执行过程是黑盒，开发者难以观察 LLM 的决策过程、工具调用参数和返回结果
2. **开发门槛高**：需要同时处理 LLM API 调用、工具注册、会话管理、状态持久化等多个复杂模块
3. **重复造轮子**：每个项目都需要重新实现相同的底层机制（消息循环、工具系统、会话存储）
4. **缺乏永续性**：现有 Agent 都是问答模式，无法实现真正的"活着"的状态

Life Agent 提供一个从简单到复杂的渐进式解决方案，先解决基础开发痛点，再逐步引入 Life-long 特性。

### 1.3 目标用户

- 需要快速原型验证 AI Agent 的开发者
- 需要可视化调试界面的 Agent 开发者
- 希望学习 LLM Agent 工作原理的技术人员

## 2. 核心概念

### 2.1 Agent

Agent 是核心抽象，代表一个具有特定能力的智能代理。每个 Agent 拥有：
- **唯一标识**（agentId）：用于区分不同的 Agent 实例
- **工具集合**：Agent 可以调用的功能
- **会话历史**：多轮对话的上下文记忆
- **配置参数**：模型选择、API 密钥等

### 2.2 工具（Tool）

工具是 Agent 能力的具体实现。一个工具包含：
- **名称**：唯一标识符
- **描述**：LLM 理解工具用途的说明
- **参数定义**：JSON Schema 格式的输入规范
- **执行函数**：实际的业务逻辑

工具是类型安全的，参数定义既用于 LLM 的函数调用，也用于运行时的输入验证。

### 2.3 会话（Session）

会话代表一次完整的对话流程。每个会话包含：
- **会话 ID**：唯一标识
- **消息历史**：用户输入、LLM 输出、工具调用、工具结果
- **元数据**：创建时间、最后活动时间、状态标记

会话支持持久化，可以跨进程恢复对话状态。

### 2.4 Query Engine

Query Engine 是 Agent 的核心执行引擎，负责：
- 管理 LLM 调用的主循环
- 处理工具调用请求
- 维护消息历史
- 流式输出响应

它的工作原理是：
1. 接收用户输入
2. 调用 LLM API（携带完整上下文）
3. 如果 LLM 请求调用工具 → 执行工具 → 返回结果给 LLM → 回到步骤 2
4. 如果 LLM 返回最终回复 → 结束本轮

## 3. 系统架构

### 3.1 整体架构

```
┌─────────────────────────────────────────────────────────────────┐
│                        Life Agent SDK                           │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │   WebUI      │  │  HTTP API    │  │   SDK Interface      │  │
│  │  (React)     │  │  (Fastify)   │  │   (JavaScript API)   │  │
│  └──────┬───────┘  └──────┬───────┘  └──────────┬───────────┘  │
│         └─────────────────┴─────────────────────┘               │
│                           │                                     │
│                  ┌────────▼────────┐                           │
│                  │   Query Engine  │                           │
│                  │  (核心执行引擎)  │                           │
│                  └────────┬────────┘                           │
│         ┌─────────────────┼─────────────────┐                  │
│  ┌──────▼──────┐  ┌──────▼──────┐  ┌──────▼──────┐             │
│  │ Tool System │  │   Session   │  │   LLM API   │             │
│  │             │  │   Storage   │  │  (Anthropic)│             │
│  └─────────────┘  └─────────────┘  └─────────────┘             │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 模块职责

#### 3.2.1 HTTP API 层
- 提供 RESTful API 供 WebUI 调用
- 支持 Server-Sent Events (SSE) 流式输出
- 端点设计：
  - `POST /api/sessions/{id}/messages` - 发送消息
  - `GET /api/sessions/{id}/stream` - 获取流式响应
  - `POST /api/sessions/{id}/permissions/{requestId}` - 响应权限请求
  - `GET /api/files/{fileId}` - 下载文件

#### 3.2.2 Query Engine
- 核心循环：`while (true) { 调用LLM; 处理工具调用; }`
- 维护消息上下文窗口
- 处理流式输出的分块和解析
- 工具调用解析和执行调度

#### 3.2.3 工具系统
- 工具注册表：名称 → 工具定义的映射
- 工具执行器：参数验证 → 权限检查 → 执行 → 结果格式化
- 内置工具集：文件操作、命令执行、网络请求等
- 自定义工具注册接口

#### 3.2.4 会话存储
- 文件系统持久化：`~/.life/agents/{agentId}/sessions/{sessionId}.json`
- 会话元数据管理（创建时间、更新时间、消息计数）
- 会话列表查询和加载

#### 3.2.5 WebUI
- 现代化 React 界面
- 聊天界面（消息气泡、输入框）
- 工具调用可视化（展开的函数调用详情）
- 文件上传/下载
- 会话管理（新建、切换、删除会话）

## 4. 数据模型

### 4.1 消息格式

消息采用类似 Claude API 的格式，便于理解和扩展：

```typescript
// 用户消息
interface UserMessage {
  role: 'user';
  content: string | ContentBlock[];
}

// 助手消息（可能包含工具调用）
interface AssistantMessage {
  role: 'assistant';
  content: string | ContentBlock[];
}

// 工具结果消息
interface ToolResultMessage {
  role: 'user';  // 工具结果作为用户消息返回给 LLM
  content: ToolResultBlock[];
}

// 内容块类型
type ContentBlock = 
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: any }
  | { type: 'tool_result'; tool_use_id: string; content: any; is_error?: boolean };
```

### 4.2 工具定义格式

```typescript
interface Tool {
  name: string;
  description: string;
  parameters: JSONSchema;  // 标准 JSON Schema
  execute: (input: any, context: ToolContext) => Promise<ToolResult>;
}

interface ToolContext {
  sessionId: string;
  agentId: string;
  // 可以扩展权限上下文、用户偏好等
}
```

### 4.3 会话存储格式

```typescript
interface Session {
  id: string;
  agentId: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  metadata: {
    title?: string;  // 自动生成或用户指定
    messageCount: number;
    // 其他元数据
  };
}
```

## 5. 关键流程

### 5.1 启动流程

1. 开发者创建 Agent 实例，提供配置（API key、工具列表、端口等）
2. Agent 初始化：
   - 确保数据目录存在（`~/.life/agents/{agentId}/`）
   - 加载已有会话列表
   - 注册内置工具 + 自定义工具
3. 启动 HTTP 服务器
4. 自动打开浏览器访问 WebUI

### 5.2 消息处理流程

1. **用户输入**：用户通过 WebUI 或 API 发送消息
2. **上下文构建**：Query Engine 组装完整的消息历史（用户消息 + 之前的助手回复 + 工具结果）
3. **LLM 调用**：调用 Anthropic API，启用流式输出
4. **响应解析**：
   - 如果是文本块 → 直接流式输出到前端
   - 如果是工具调用块 → 暂停输出，执行工具
5. **工具执行**：
   - 根据工具名称找到对应的执行函数
   - 验证输入参数（JSON Schema 校验）
   - 执行工具逻辑
   - 返回结果（成功或错误）
6. **循环或结束**：
   - 如果有工具结果 → 将结果加入上下文 → 回到步骤 3（再次调用 LLM）
   - 如果是最终回复 → 结束本轮，等待用户新输入

### 5.3 工具调用可视化流程

1. LLM 请求调用工具时，立即通过 SSE 发送事件到前端
2. 前端显示"正在调用工具"的状态指示器
3. 工具执行完成后，显示工具调用详情（参数、返回值、执行时间）
4. 继续流式显示 LLM 基于工具结果的回复

### 5.4 会话持久化流程

1. 每次消息轮次结束后，自动保存会话到文件
2. 会话文件以 JSON 格式存储，便于人工查看和调试
3. 支持会话列表查询（按时间排序）
4. 支持加载历史会话并恢复对话

## 6. 接口设计

### 6.1 SDK 使用方式

```javascript
import { Agent, buildTool } from 'life-agent';
import dotenv from 'dotenv';

dotenv.config();

// 定义自定义工具
const CrawlerTool = buildTool({
  name: 'WebCrawler',
  description: '爬取网页内容',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: '目标 URL' },
      maxLength: { type: 'number', description: '最大长度' }
    },
    required: ['url']
  },
  execute: async ({ url, maxLength = 5000 }) => {
    // 爬取逻辑
    return { content: '...', crawledAt: Date.now() };
  }
});

// 创建 Agent
const agent = new Agent({
  agentId: 'my-assistant',
  name: '我的助手',
  apiKey: process.env.ANTHROPIC_API_KEY,
  model: 'claude-sonnet-4-6',
  port: 8000,
  tools: [CrawlerTool]
});

// 自动启动 HTTP 服务器和 WebUI
console.log(`Agent 运行中: http://localhost:${agent.port}`);
```

### 6.2 工具构建 API

```javascript
// 方式 1：使用 buildTool 工厂函数
const MyTool = buildTool({
  name: 'ToolName',
  description: 'Tool description',
  parameters: { /* JSON Schema */ },
  execute: async (input, context) => {
    return { result: '...' };
  }
});

// 方式 2：使用装饰器模式（可选的高级功能）
class MyTool {
  @tool()
  async execute(@param('query') query: string) {
    return { result: '...' };
  }
}
```

### 6.3 配置选项

```typescript
interface AgentConfig {
  // 必需
  agentId: string;           // 唯一标识
  apiKey: string;            // Anthropic API Key
  
  // 可选
  name?: string;             // 显示名称（默认使用 agentId）
  baseUrl?: string;          // 自定义 API 地址
  model?: string;            // 模型选择（默认 claude-sonnet-4-6）
  port?: number;             // HTTP 端口（默认 8000）
  host?: string;             // 绑定地址（默认 0.0.0.0）
  rootDir?: string;          // 数据根目录（默认 ~/.life）
  tools?: Tool[];            // 自定义工具列表
  autoStart?: boolean;       // 自动启动服务器（默认 true）
  enableWebUI?: boolean;     // 启用 WebUI（默认 true）
  
  // 高级选项
  maxTurns?: number;         // 单轮对话最大 LLM 调用次数（防止无限循环）
  systemPrompt?: string;     // 自定义系统提示词
}
```

## 7. 内置工具集

### 7.1 文件操作工具

- **FileRead**：读取文件内容
- **FileWrite**：写入文件
- **FileEdit**：编辑文件（基于字符串替换或 diff）
- **Glob**：批量查找文件
- **Grep**：内容搜索

### 7.2 命令执行工具

- **Bash**：执行 shell 命令
- **BashBackground**：后台执行命令

### 7.3 交互式工具

- **AskUserQuestion**：向用户提问并等待回答
- **AskUserToSelect**：让用户从选项中选择
- **SendFileToUser**：向用户发送文件

### 7.4 任务管理工具

- **TaskCreate**：创建后台任务
- **TaskList**：列出任务
- **TaskGet**：获取任务详情
- **TaskUpdate**：更新任务
- **TaskStop**：停止任务

### 7.5 网络工具

- **WebFetch**：获取网页内容
- **WebSearch**：搜索网络内容

## 8. 技术选型

### 8.1 后端

- **运行时**：Node.js 20+
- **框架**：Fastify（高性能 HTTP 框架）
- **API 客户端**：@anthropic-ai/sdk
- **文件存储**：原生 fs/promises（JSON 文件）
- **验证**：zod（运行时类型校验）

### 8.2 前端

- **框架**：React 19
- **构建**：Vite
- **样式**：Tailwind CSS
- **组件库**：Radix UI（无样式组件）
- **Markdown 渲染**：react-markdown

### 8.3 开发工具

- **类型检查**：TypeScript 5.6+
- **代码风格**：Biome（比 ESLint/Prettier 更快）
- **包管理器**：pnpm

## 9. 目录结构

```
life-agent/
├── src/
│   ├── index.ts              # SDK 入口，导出主要 API
│   ├── agent.ts              # Agent 类实现（支持 multi-agent Room）
│   ├── query-engine.ts       # QueryEngine 核心引擎（支持群聊上下文）
│   ├── server.ts             # HTTP 服务器 (Fastify)
│   ├── session.ts            # 会话管理（支持群聊模式）
│   ├── session-storage.ts    # 会话持久化 (JSONL)
│   ├── session-memory.ts     # Session 级别记忆
│   ├── memory.ts             # 记忆管理（自动提取与注入）
│   ├── memory-extractor.ts   # 记忆自动提取器
│   ├── compact.ts            # 上下文压缩
│   ├── room.ts               # Room 多智能体房间
│   ├── room-manager.ts       # Room 管理器
│   ├── room-routes.ts        # Room REST API
│   ├── room-types.ts         # Room 类型定义
│   ├── types.ts              # 共享类型定义
│   ├── mcp/                  # MCP 支持
│   │   ├── client.ts         # MCP 客户端
│   │   ├── manager.ts        # MCP 管理器
│   │   ├── tool-adapter.ts   # 工具适配器
│   │   └── types.ts          # MCP 类型
│   ├── tools/
│   │   ├── index.ts          # 工具注册表
│   │   ├── base.ts           # 工具基类
│   │   ├── bash.ts           # Bash 工具
│   │   ├── file-read.ts      # 文件读取
│   │   ├── file-write.ts     # 文件写入
│   │   ├── file-edit.ts      # 文件编辑
│   │   ├── glob.ts           # Glob 工具
│   │   └── grep.ts           # Grep 工具
│   └── utils/
│       ├── logger.ts         # 日志工具
│       └── paths.ts          # 路径管理
├── webui/                    # React 前端
│   └── src/
│       ├── App.tsx           # 主应用（Feishu 风格）
│       ├── components/       # 组件
│       └── lib/              # 工具函数
├── examples/                 # 示例代码
│   └── basic-agent.ts        # 多 Agent Room 示例
├── docs/                     # 文档
│   ├── DESIGN.md             # 架构设计（中文）
│   ├── PHASE2-DESIGN.md      # Phase 2 设计
│   └── subsystems/           # 子系统设计
├── test/                     # 测试文件
├── package.json
├── tsconfig.json
└── README.md
```

## 10. 开发路线图

### Phase 1: 基础 Agent SDK（已完成）

这是 Life Agent 的"身体"和"神经系统"，实现传统 Agent 的基础能力。

**核心目标**：实现可运行的 Agent 基础框架

- [x] 设计文档
- [x] Agent 和 QueryEngine 基础实现
- [x] HTTP API 和 SSE 流式输出
- [x] 基础 WebUI（聊天界面）
- [x] 文件操作工具集（FileRead/Write/Edit/Glob/Grep）
- [x] 会话持久化（Session Storage）
- [x] Bash 命令执行工具
- [x] 基础工具集完成

**交付物**：开发者可以通过 SDK 创建具有工具调用能力的 Agent，并自带调试界面

---

### Phase 2: 交互与任务系统（已完成）

增强 Agent 的交互能力和任务管理能力。

- [x] MCP 支持（Model Context Protocol）
- [x] 多 Agent Room 系统（群聊协作）
- [x] 身份系统（Identity/角色定义）
- [x] 流式传输优化（打字机效果）
- [x] 记忆系统（Memory 自动提取与注入）
- [x] 上下文压缩（Auto-compact）
- [x] 错误处理和重试机制
- [x] 文档和示例完善

**交付物**：Agent 可以执行复杂的多步骤任务，支持多 Agent 协作和 MCP 扩展

---

### Phase 3: Life-long Agent 基础（永续运行）（规划中）

开始引入 Life Agent 的核心特性：**Agent 不再"休眠"，而是持续运行**。

- [ ] **持久化运行架构**：Agent 作为守护进程运行
- [ ] **心跳机制**：定期自检和状态报告
- [ ] **事件驱动系统**：外部事件触发 Agent 响应（不仅是用户输入）
- [ ] **内存管理系统**：长期记忆的存储和检索
- [ ] **时间感知**：Agent 知道时间流逝，可以安排定时任务
- [ ] **配置热更新**：无需重启即可更新配置

**交付物**：Agent 可以 24/7 运行，响应各种事件，而不仅限于用户提问

---

### Phase 4: 自主决策系统（有灵魂的 Agent）

Agent 开始拥有**自主决策能力**，自己决定"看什么、做什么"。

- [ ] **感知系统**：定期扫描关注的数据源（RSS、API、文件变化等）
- [ ] **兴趣模型**：Agent 有自己的"兴趣点"，决定关注什么
- [ ] **决策引擎**：基于内部状态和目标自主决定行动
- [ ] **目标系统**：可以设定长期和短期目标
- [ ] **优先级管理**：多个任务时自主决定优先级
- [ ] **主动报告**：主动通知用户重要信息，而非被动等待提问

**交付物**：Agent 像人一样"活着"，主动做决策，主动与用户互动

---

### Phase 5: 梦境与学习（深度进化）

Agent 可以"做梦"，在低活动期整理记忆、学习进化。

- [ ] **梦境模式**：低活动期进入梦境，整理和压缩记忆
- [ ] **记忆压缩**：长对话摘要，提取关键信息
- [ ] **模式学习**：从交互中学习用户的习惯和偏好
- [ ] **自我优化**：基于历史表现优化决策策略
- [ ] **知识图谱**：构建和维护知识图谱
- [ ] **反思能力**：回顾自己的决策，总结经验教训

**交付物**：Agent 会越用越聪明，真正了解用户，具有独特的"记忆"

---

### Phase 6: 社交与多角色（数字生命）

Agent 可以在多个社交场景中像真人一样交互。

- [ ] **群聊集成**：接入微信群、Discord、Slack 等
- [ ] **角色识别**：在不同群里自动切换角色（专家、朋友、助手）
- [ ] **社交礼仪**：知道何时说话、何时沉默
- [ ] **多人对话**：跟踪多个参与者的上下文
- [ ] **关系维护**：记住与每个人的关系和历史
- [ ] **个性养成**：形成独特的性格特征

**交付物**：Agent 成为数字世界的"原住民"，可以像真人一样社交

---

### Phase 7: 生态与扩展（部分已完成）

构建完整的 Life Agent 生态。

- [x] **MCP (Model Context Protocol)** 支持
- [x] **多 Agent 协作**：Agent 之间可以互动和协作
- [ ] **插件系统**：第三方扩展机制
- [ ] **权限与安全管理**：精细的权限控制
- [ ] **部署与运维**：生产环境部署方案
- [ ] **市场与分享**：Agent 模板和工具市场

**交付物**：完整的 Life Agent 平台，开发者可以创建和分享个性化的数字生命

## 11. 设计原则

1. **简单优先**：API 设计简洁直观，降低学习成本
2. **即时反馈**：所有操作都有可视化反馈，工具调用过程透明
3. **类型安全**：完整的 TypeScript 类型支持，编译时捕获错误
4. **渐进增强**：核心功能稳定，高级功能可选
5. **开发体验**：热更新、详细日志、友好的错误提示

## 12. 风险和对策

| 风险 | 影响 | 对策 |
|------|------|------|
| LLM API 调用超时 | 用户体验差 | 实现超时重试，流式输出保持连接 |
| 工具执行安全风险 | 系统安全受损 | 文件操作限制在工作目录，命令执行需要确认 |
| 长对话上下文超限 | API 调用失败 | 实现上下文压缩（摘要或截断） |
| 并发会话冲突 | 数据损坏 | 文件写入使用临时文件+原子重命名 |

---

**当前阶段**：Phase 1 & 2 已完成，Phase 7 (MCP + 多 Agent 协作) 已实现

**下一步**：根据用户反馈持续优化多 Agent 协作体验，规划 Phase 3 永续运行功能