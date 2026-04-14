# Life Agent

A Life-long AI Agent SDK with built-in WebUI.

## Quick Start

```bash
# Install dependencies
pnpm install

# Copy environment variables
cp .env.example .env
# Edit .env and add your API key

# Run example
pnpm example
```

## Development

```bash
# Run in development mode
pnpm dev

# Build
pnpm build

# Run tests
pnpm test
```

## WebUI

```bash
cd webui
pnpm install
pnpm dev      # Development server
pnpm build    # Build to src/static
```

## Usage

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
  tools: [MyTool, ...getDefaultTools()]
});
```
