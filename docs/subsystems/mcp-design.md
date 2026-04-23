# MCP (Model Context Protocol) 支持设计

## 一句话总结

Life Agent 通过内置 MCP Client 连接外部 MCP Server，将外部工具无缝接入 Agent 的工具箱，Agent 无需感知工具来自本地还是远程。

---

## 1. 核心概念

```
┌─────────────────────────────────────────┐
│           Life Agent (MCP Client)       │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐ │
│  │ Bash    │  │ FileRead│  │  MCP    │ │  ← 对 QueryEngine 而言无差别
│  │ (builtin)│  │(builtin)│  │(external│ │
│  └─────────┘  └─────────┘  └─────────┘ │
│       ↑              ↑           ↑      │
│       └──────────────┴───────────┘      │
│              Tool Registry              │
│                   ↑                     │
│            QueryEngine                  │
└─────────────────────────────────────────┘
              │         │         │
              ▼         ▼         ▼
         ┌────────┐ ┌──────┐ ┌──────────┐
         │stdio   │ │ sse  │ │  http    │  ← MCP Server (外部)
         │sqlite  │ │github│ │  fetch   │
         └────────┘ └──────┘ └──────────┘
```

MCP 是 Anthropic 提出的开放协议，标准化 LLM 与外部工具的交互方式。Life Agent 作为 MCP Client，可以像调用内置工具一样调用外部 MCP Server 提供的工具。

---

## 2. What：MCP 支持是什么

Life Agent 内置 **MCP Client Manager**，负责：

1. **连接管理**：根据配置启动和管理多个 MCP Server 连接
2. **工具发现**：自动拉取外部 MCP Server 的工具列表
3. **工具转换**：将 MCP 工具格式转换为 Life Agent 的 `Tool` 格式
4. **透明调用**：QueryEngine 无感知地调用 MCP 工具

**不支持的功能（Phase 2 范围内）**：
- Life Agent 不作为 MCP Server 对外暴露（Claude Code 支持，但我们当前不需要）
- MCP Prompts/Resources（Phase 3 再考虑）

---

## 3. Why：为什么需要

### 3.1 现有问题

当前 Life Agent 的工具都是内置的（Bash、FileRead、FileWrite 等）。要新增能力必须修改代码：

- 想支持数据库查询？写新 Tool + 发版
- 想连接 GitHub API？写新 Tool + 发版
- 想用第三方服务？写新 Tool + 发版

### 3.2 MCP 带来的价值

| 维度 | 无 MCP | 有 MCP |
|------|--------|--------|
| 新增能力 | 改代码、发版 | 改配置、重启 |
| 工具生态 | 自己维护 | 复用社区生态 |
| 隔离性 | 同一进程 | 独立进程/服务 |
| 安全性 | 共享环境 | 沙箱运行 |

**具体场景**：
- 用户想让 Agent 查询本地 SQLite：启动 `mcp-server-sqlite`
- 用户想让 Agent 操作 GitHub：启动 `mcp-server-github`
- 用户想让 Agent 使用内部 API：启动自定义 MCP Server

---

## 4. Where：代码与存储位置

### 4.1 新增模块

```
src/
├── mcp/
│   ├── client.ts              # MCPClient 封装
│   ├── manager.ts             # MCPClientManager 连接管理
│   ├── config.ts              # 配置解析与验证
│   ├── tool-adapter.ts        # MCP Tool → Life Agent Tool 转换
│   └── types.ts               # 类型定义
```

### 4.2 修改模块

```
src/
├── agent.ts                   # 初始化时启动 MCP Manager
├── query-engine.ts            # 工具调用时区分 builtin/mcp
├── tools/
│   └── index.ts               # 工具注册时合并 MCP 工具
```

### 4.3 配置存储

```
~/.life/
├── mcp.json                   # MCP 服务器配置（类似 claude_desktop_config.json）
│   └── mcpServers: {          # 服务器列表
│       sqlite: {              # 服务器名称（自定义）
│         command: "npx",
│         args: ["-y", "@modelcontextprotocol/server-sqlite", "/path/to/db"]
│       },
│       github: {
│         command: "npx",
│         args: ["-y", "@modelcontextprotocol/server-github"],
│         env: { GITHUB_PERSONAL_ACCESS_TOKEN: "..." }
│       }
│     }
└── agents/
    └── {agentId}/
        └── mcp-tools.json     # 该 Agent 可用的 MCP 工具缓存（自动生成）
```

---

## 5. Who & When：谁使用、何时加载

| 时机 | 行为 | 触发者 |
|------|------|--------|
| Agent 初始化 | 读取 `~/.life/mcp.json`，连接配置的 MCP Server | Agent 构造函数 |
| 连接成功 | 调用 `listTools()`，缓存工具列表 | MCPClientManager |
| 工具注册 | 将 MCP 工具合并到 Agent.tools | Agent.init() |
| 工具调用 | QueryEngine 调用 MCP Tool → MCPClient → Server | QueryEngine |
| Agent 停止 | 断开所有 MCP 连接 | Agent.stop() |
| 配置变更 | 用户修改 `mcp.json` 后重启 Agent | 用户 |

---

## 6. How：实现方案

### 6.1 架构分层

```
┌─────────────────────────────────────────────┐
│  Agent Layer                                 │
│  - agent.ts 初始化时传入 mcpConfig            │
│  - Agent.tools 包含 builtin + mcp 工具        │
└─────────────────────────────────────────────┘
                     ↑
┌─────────────────────────────────────────────┐
│  Tool Registry                               │
│  - tools/index.ts 合并注册                    │
│  - MCP 工具前缀: mcp__{server}__{tool}       │
└─────────────────────────────────────────────┘
                     ↑
┌─────────────────────────────────────────────┐
│  QueryEngine                                 │
│  - 调用工具时判断 isMcp                       │
│  - builtin: 直接执行                          │
│  - mcp: 通过 MCPClient 转发                   │
└─────────────────────────────────────────────┘
                     ↑
┌─────────────────────────────────────────────┐
│  MCPClientManager                            │
│  - 管理多个 MCPClient 实例                    │
│  - 连接/重连/健康检查                         │
└─────────────────────────────────────────────┘
                     ↑
┌─────────────────────────────────────────────┐
│  MCPClient (per server)                      │
│  - @modelcontextprotocol/sdk Client           │
│  - Transport: stdio / sse / http              │
│  - listTools() / callTool()                   │
└─────────────────────────────────────────────┘
                     ↑
┌─────────────────────────────────────────────┐
│  MCP Server (外部进程/服务)                   │
│  - stdio: 本地命令启动的子进程                 │
│  - sse/http: 远程服务                         │
└─────────────────────────────────────────────┘
```

### 6.2 核心类设计

#### MCPClient

封装 `@modelcontextprotocol/sdk` 的 Client，负责单个 Server 的连接和调用。

```typescript
class MCPClient {
  serverName: string
  private client: Client
  private transport: StdioClientTransport | SSEClientTransport | ...

  async connect(): Promise<void>
  async disconnect(): Promise<void>
  async listTools(): Promise<Tool[]>
  async callTool(name: string, args: object): Promise<CallToolResult>
  isConnected(): boolean
}
```

#### MCPClientManager

管理所有 MCP 连接，提供统一入口。

```typescript
class MCPClientManager {
  private clients: Map<string, MCPClient>  // serverName → client
  private toolMap: Map<string, string>     // toolFullName → serverName

  async initialize(config: MCPConfig): Promise<void>
  async disconnectAll(): Promise<void>
  getAllTools(): Tool[]                    // 所有 MCP 工具合并
  async callTool(fullName: string, args: object): Promise<unknown>
  parseToolName(fullName: string): { serverName: string; toolName: string }
}
```

**工具命名**：`mcp__{serverName}__{toolName}`

例如：`mcp__sqlite__query`、`mcp__github__create_issue`

#### ToolAdapter

将 MCP 的 `Tool` 格式转换为 Life Agent 的 `ToolDef` 格式。

```typescript
function adaptMcpTool(mcpTool: McpTool, serverName: string): Tool {
  return buildTool({
    name: buildMcpToolName(serverName, mcpTool.name),
    description: mcpTool.description,
    parameters: mcpTool.inputSchema,     // JSON Schema → 直接透传
    isMcp: true,
    async call(args, context) {
      const result = await mcpManager.callTool(this.name, args)
      return formatMcpResult(result)     // MCP Result → string/object
    },
  })
}
```

### 6.3 配置格式

兼容 `claude_desktop_config.json`，支持 `stdio` 和 `sse` 两种传输。

```json
{
  "mcpServers": {
    "sqlite": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-sqlite", "/path/to/db.sqlite"]
    },
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "${GITHUB_TOKEN}"
      }
    },
    "remote-api": {
      "type": "sse",
      "url": "https://api.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${API_KEY}"
      }
    }
  }
}
```

### 6.4 QueryEngine 调用流程

```
QueryEngine.submit()
    │
    ▼
LLM 返回 tool_use
    │
    ▼
查找 Tool 定义
    │
    ├── builtin Tool ──► 直接执行 tool.call()
    │
    └── MCP Tool ─────► 解析 serverName + toolName
              │
              ▼
        MCPClientManager.callTool()
              │
              ▼
        MCPClient.callTool(args)
              │
              ▼
        Transport (stdio/sse/http)
              │
              ▼
        MCP Server 执行
              │
              ▼
        返回结果 → format → 继续 LLM 循环
```

**关键**：QueryEngine 不感知工具来源，统一通过 `tool.call()` 调用。

### 6.5 生命周期管理

```
Agent 初始化
    │
    ▼
读取 ~/.life/mcp.json
    │
    ├── 无配置 ──► 跳过，只有 builtin 工具
    │
    └── 有配置 ──► MCPClientManager.initialize()
              │
              ├── 对每个 server：
              │   1. 启动 Transport（stdio 子进程 / sse 连接）
              │   2. Client.connect()
              │   3. Client.listTools() → 缓存
              │   4. ToolAdapter 转换为 Life Agent Tool
              │
              └── 合并到 Agent.tools
    │
    ▼
Agent 运行（QueryEngine 使用合并后的工具）
    │
    ▼
Agent.stop()
    │
    └── MCPClientManager.disconnectAll()
        ├── stdio: kill 子进程
        └── sse/http: 关闭连接
```

### 6.6 错误处理

| 场景 | 行为 |
|------|------|
| MCP Server 启动失败 | 记录错误，该 Server 的工具不可用，不影响其他 Server |
| 连接断开 | 标记为 disconnected，工具调用时返回错误提示 |
| 工具调用超时 | 10 分钟超时（跟随 MCP 规范），返回 timeout 错误 |
| 工具返回 isError | 将错误内容传给 LLM，由 LLM 决定如何处理 |

---

## 7. 与 Claude Code 的差异

| 特性 | Claude Code | Life Agent |
|------|-------------|------------|
| MCP Server | ✅ 支持（暴露自身工具） | ❌ 暂不支持 |
| MCP Client | ✅ 支持（stdio/sse/http/ws/sdk） | ✅ 支持（stdio/sse/http） |
| 插件集成 | ✅ 插件可带 MCP Server | ❌ 暂无插件系统 |
| OAuth 认证 | ✅ 完整支持 | ❌ Phase 2 仅支持 header/token |
| 工具权限 | ✅ 细粒度控制 | ❌ 复用 Agent 现有权限模型 |
| Prompts/Resources | ✅ 支持 | ❌ Phase 2 不支持 |

**取舍理由**：
- 不做 MCP Server：Life Agent 当前是应用层 SDK，不是工具平台
- 不做插件集成：插件系统属于 Phase 7
- 不做 OAuth：Phase 2 先支持基础传输，OAuth 在 Phase 3 补充

---

## 8. 实现顺序

1. **基础类型**：`src/mcp/types.ts` — MCP 配置类型
2. **配置解析**：`src/mcp/config.ts` — 读取 `~/.life/mcp.json`
3. **MCPClient**：`src/mcp/client.ts` — 单个 Server 连接封装
4. **Manager**：`src/mcp/manager.ts` — 多连接管理
5. **ToolAdapter**：`src/mcp/tool-adapter.ts` — 格式转换
6. **接入 Agent**：修改 `agent.ts` 初始化 MCP Manager
7. **接入 QueryEngine**：工具调用时路由到 MCP

---

## 9. 一句话总结

Life Agent 内置 MCP Client，读取配置、连接外部 MCP Server、将其工具转换为 Agent 工具，让 QueryEngine 无感知地调用外部能力。