# Life Agent

A Life-long AI Agent SDK with built-in WebUI. Create persistent AI agents with tool-calling capabilities, automatic memory management, multi-agent collaboration, and MCP (Model Context Protocol) support.

[English](#features) | [中文文档](docs/DESIGN.md)

## Features

- **Persistent Sessions**: Conversations are saved and can be resumed across restarts
- **Tool System**: Built-in tools for file operations, bash commands, code search, and more
- **MCP Support**: Connect external MCP servers to extend agent capabilities
- **Multi-Agent Collaboration**: Agents can work together in shared rooms with real-time streaming
- **WebUI**: Modern React-based interface inspired by Feishu/Lark
- **Memory Management**: Automatic memory extraction and injection into context
- **Context Compaction**: Automatically manages long conversations to stay within token limits

## Quick Start

```bash
# Clone the repository
git clone https://github.com/life-agent/life-agent.git
cd life-agent

# Install dependencies
pnpm install
cd webui && pnpm install && cd ..

# Copy environment variables
cp .env.example .env
# Edit .env and add your API key

# Run the example
pnpm example
```

## Development

```bash
# Run in development mode with hot reload
pnpm dev

# Build TypeScript
pnpm build

# Run tests
pnpm test

# Lint code
pnpm lint

# Format code
pnpm format
```

## WebUI

```bash
cd webui

# Development server with hot reload
pnpm dev

# Build for production (outputs to src/static/)
pnpm build
```

## Usage

### Basic Agent

```typescript
import { Agent, buildTool, getDefaultTools } from 'life-agent';

const MyTool = buildTool({
  name: 'MyTool',
  description: 'My custom tool',
  parameters: {
    type: 'object',
    properties: {
      query: { type: 'string' }
    },
    required: ['query']
  },
  execute: async ({ query }) => {
    return { result: `Processed: ${query}` };
  }
});

const agent = new Agent({
  agentId: 'my-agent',
  name: 'My Agent',
  apiKey: process.env.API_KEY,
  tools: [MyTool, ...getDefaultTools()],
  port: 8765
});
```

### Multi-Agent Room

```typescript
import Fastify from 'fastify';
import { Agent, getDefaultTools, RoomManager, registerRoomRoutes } from 'life-agent';

const app = Fastify();
const roomManager = new RoomManager({ rootDir: process.env.HOME + '/.life' });

// Create agents
const agent1 = new Agent({ agentId: 'agent1', name: 'Agent 1', ... });
const agent2 = new Agent({ agentId: 'agent2', name: 'Agent 2', ... });

// Register room routes
registerRoomRoutes(app, { roomManager, agents: new Map([['agent1', agent1], ['agent2', agent2]]) });

// Create a room and register agents
const room = roomManager.getOrCreateRoom('my-room');
room.registerAgent(agent1);
room.registerAgent(agent2);

// Post a message
room.postMessage({
  id: 'msg-1',
  senderId: 'user',
  senderType: 'user',
  senderName: 'User',
  content: 'Discuss the architecture',
  createdAt: Date.now()
});
```

### MCP Configuration

Create `~/.life/mcp.json` to connect external MCP servers:

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp"]
    }
  }
}
```

## Project Structure

```
life-agent/
├── src/                    # SDK source code
│   ├── agent.ts           # Main Agent class
│   ├── query-engine.ts    # LLM interaction loop with tool calling
│   ├── session.ts         # Session management
│   ├── session-storage.ts # Persistent session storage (JSONL)
│   ├── server.ts          # HTTP server with Fastify
│   ├── room.ts           # Multi-agent room implementation
│   ├── room-manager.ts   # Room management
│   ├── room-routes.ts    # REST API routes for rooms
│   ├── memory.ts         # Memory management
│   ├── memory-extractor.ts # Auto-extract insights
│   ├── compact.ts        # Context compaction
│   ├── mcp/              # MCP client implementation
│   │   ├── client.ts
│   │   ├── manager.ts
│   │   └── tool-adapter.ts
│   ├── tools/            # Built-in tools
│   │   ├── bash.ts
│   │   ├── file-read.ts
│   │   ├── file-write.ts
│   │   ├── file-edit.ts
│   │   ├── glob.ts
│   │   └── grep.ts
│   └── ...
├── webui/                # React frontend
│   └── src/
│       ├── App.tsx
│       └── components/
├── examples/             # Example implementations
│   └── basic-agent.ts    # Multi-agent room example
├── docs/                 # Documentation
│   ├── DESIGN.md         # Chinese design document
│   ├── PHASE2-DESIGN.md  # Phase 2 design
│   └── subsystems/       # Subsystem designs
└── test/                 # Test files
```

## Configuration

Create a `.env` file with:

```env
API_KEY=your-api-key
BASE_URL=https://api.anthropic.com  # or your API endpoint
MODEL=claude-sonnet-4-6
MAX_TOKENS=8192
PORT=8765
HOST=0.0.0.0
```

### Agent Configuration Options

```typescript
interface AgentConfig {
  agentId: string;              // Unique identifier (required)
  apiKey: string;               // API key (required)
  name?: string;                // Display name
  baseUrl?: string;             // Custom API endpoint
  model?: string;               // Model name (default: claude-sonnet-4-6)
  port?: number;                // HTTP port (default: 8000)
  host?: string;                // Bind address (default: 0.0.0.0)
  rootDir?: string;             // Data directory (default: ~/.life)
  basePath?: string;            // URL base path for multi-agent
  tools?: Tool[];               // Custom tools
  autoStart?: boolean;          // Auto-start server (default: true)
  enableWebUI?: boolean;        // Enable WebUI (default: true)
  enableAutoMemory?: boolean;   // Enable memory extraction (default: true)
  enableAutoCompact?: boolean;  // Enable context compaction (default: true)
  contextWindow?: number;       // Context window size (default: 128000)
  compactThresholdPct?: number;   // Compaction threshold (default: 70)
  maxTurns?: number;            // Max turns per query (default: 50)
  systemPrompt?: string;        // Custom system prompt
  initialIdentity?: string;     // Initial identity.md content
}
```

## API Endpoints

### Session API
- `GET /api/sessions` - List all sessions
- `POST /api/sessions/:sessionId/messages` - Send a message
- `GET /api/sessions/:sessionId/stream` - Stream responses (SSE)
- `GET /api/sessions/:sessionId/messages` - Get messages
- `GET /api/files/:fileId` - Download file

### Room API (Multi-Agent)
- `GET /api/rooms` - List all rooms
- `POST /api/rooms` - Create a room
- `GET /api/rooms/:roomId` - Get room info
- `DELETE /api/rooms/:roomId` - Delete room
- `POST /api/rooms/:roomId/messages` - Post message
- `GET /api/rooms/:roomId/messages` - Get messages
- `GET /api/rooms/:roomId/events` - Subscribe to events (SSE)
- `POST /api/rooms/:roomId/pause` - Pause room
- `POST /api/rooms/:roomId/resume` - Resume room
- `POST /api/rooms/:roomId/participants` - Add participant

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for version history.

## License

MIT License - see [LICENSE](LICENSE) for details.
