# Life Agent

A Life-long AI Agent SDK with built-in WebUI. Create persistent AI agents with tool-calling capabilities, automatic memory management, and multi-agent collaboration support.

## Features

- **Persistent Sessions**: Conversations are saved and can be resumed across restarts
- **Tool System**: Built-in tools for file operations, bash commands, code search, and more
- **Multi-Agent Collaboration**: Agents can work together in shared rooms with real-time streaming
- **WebUI**: Modern React-based interface inspired by Feishu/Lark
- **Memory Management**: Automatic memory extraction and injection into context
- **Context Compaction**: Automatically manages long conversations to stay within token limits
- **MCP Support**: Model Context Protocol for extensible tool integration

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
import { RoomManager } from 'life-agent';

const roomManager = new RoomManager({ rootDir: process.env.HOME + '/.life' });
const room = roomManager.getOrCreateRoom('my-room');

// Register agents to the room
room.registerAgent(agent1);
room.registerAgent(agent2);

// Send messages
room.postMessage({
  id: 'msg-1',
  senderId: 'user',
  senderType: 'user',
  content: 'Discuss the architecture'
});
```

## Project Structure

```
life-agent/
├── src/              # SDK source code
│   ├── agent.ts      # Main Agent class
│   ├── query-engine.ts   # LLM interaction loop
│   ├── session.ts    # Session management
│   ├── server.ts     # HTTP server
│   ├── tools/        # Built-in tools
│   └── ...
├── webui/            # React frontend
├── examples/         # Example implementations
├── docs/             # Documentation
└── test/             # Test files
```

## Configuration

Create a `.env` file with:

```env
API_KEY=your-api-key
BASE_URL=https://api.anthropic.com  # or your API endpoint
MODEL=claude-sonnet-4-6
MAX_TOKENS=8192
PORT=8765
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

## License

MIT License - see [LICENSE](LICENSE) for details.
