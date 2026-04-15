# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Life Agent** is a Life-long AI Agent SDK with built-in WebUI. It provides a framework for building LLM-based agents with tool-calling capabilities, persistent sessions, automatic memory management, and context compaction.

**Current Phase**: Phase 1 - Foundation SDK with traditional agent capabilities (QueryEngine, Tools, WebUI).

## Package Manager

This project uses **pnpm** (v10.8.1). Always use pnpm instead of npm/yarn.

## Development Commands

### Starting the Application

**Always use `restart.sh` to start the application.** This script properly stops existing processes, rebuilds the WebUI, and starts the server.

```bash
./restart.sh
```

The script will:
1. Kill existing server processes
2. Rebuild the WebUI (`cd webui && pnpm build`)
3. Start the server on port 8000
4. Output the WebUI URL when ready

### Backend

```bash
# Install dependencies
pnpm install

# Run the example agent (only if not using restart.sh)
pnpm example

# Development mode with hot reload
pnpm dev

# Build TypeScript to dist/
pnpm build

# Run tests with Vitest
pnpm test

# Run a single test file
pnpm test -- src/path/to/test.ts
```

### Frontend (WebUI)

```bash
cd webui

# Install dependencies
pnpm install

# Development server with hot reload
pnpm dev

# Build to src/static/ (served by backend)
pnpm build
```

## Project Structure

```
life-agent/
├── src/                          # SDK source
│   ├── agent.ts                  # Main Agent class
│   ├── query-engine.ts           # Core LLM interaction loop
│   ├── session.ts                # Session management
│   ├── session-storage.ts        # JSONL-based persistence
│   ├── server.ts                 # Fastify HTTP server + SSE
│   ├── memory.ts                 # Memory manager (auto-injection)
│   ├── memory-extractor.ts       # Auto-extract insights from conversations
│   ├── compact.ts                # Context compaction manager
│   ├── types.ts                  # TypeScript type definitions
│   ├── tools/                    # Built-in tools
│   ├── utils/                    # Logger and path utilities
│   └── static/                   # WebUI build output
├── webui/                        # React frontend
│   └── src/
│       ├── components/           # React components
│       ├── hooks/                # Custom hooks (useSSE)
│       └── lib/                  # Utilities
├── examples/                     # Example agents
└── docs/                         # Documentation
    ├── DESIGN.md                 # Full architecture and roadmap
    └── memory-design.md          # Memory system design
```

## Architecture

### Core Components

1. **Agent** (`src/agent.ts`)
   - Main entry point for creating an agent
   - Manages tools, sessions, memory, and server
   - Configuration via `AgentConfig` interface

2. **QueryEngine** (`src/query-engine.ts`)
   - Implements the core `while(true)` loop: LLM call → tool execution → response
   - Handles streaming SSE events to clients
   - Integrates memory injection and context compaction

3. **Session Storage** (`src/session-storage.ts`)
   - Persists sessions as JSONL files
   - Directory structure: `~/.life/agents/{agentId}/sessions/{sessionId}/`
   - Files: `history.jsonl` (messages), `history_llm.jsonl` (LLM logs)

4. **Tool System** (`src/tools/`)
   - Tools are created via `buildTool()` helper
   - Built-in tools: bash, file-read, file-write, file-edit, grep, glob
   - Tools receive a `ToolContext` with logger and file registry

5. **Memory System** (`src/memory.ts`, `src/memory-extractor.ts`)
   - Two-level memory: shared (cross-session) and session-specific
   - Automatic memory injection into system prompts
   - Memory extraction runs after each conversation

6. **Context Compaction** (`src/compact.ts`)
   - Automatically compacts conversation history when context window fills
   - Summarizes older messages to preserve tokens

### Data Flow

```
User Input → Session → QueryEngine → LLM API
                                    ↓
                              Tool Calls (if any)
                                    ↓
                              SSE Events → WebUI
                                    ↓
                              Memory Extraction (async)
```

### Configuration

Create a `.env` file (copy from `.env.example`):

```bash
API_KEY=your-api-key
BASE_URL=https://api.anthropic.com  # or other compatible endpoint
MODEL=claude-sonnet-4-6
MAX_TOKENS=8192
```

### Key TypeScript Types

- `AgentConfig` - Agent initialization options
- `Tool` - Tool definition interface
- `Message` - Conversation message (UserMessage | AssistantMessage)
- `SSEEvent` - Server-sent event types for WebUI communication

## WebUI

The WebUI is a React + Vite application that communicates with the backend via SSE (Server-Sent Events).

- **Development**: Runs on its own port (default 5173), proxies API requests to backend
- **Production**: Built files served by Fastify from `src/static/`
- **basePath support**: Agent can be configured with a `basePath` for multi-agent deployment on same port

### Testing the WebUI

**Always use chrome-devtools MCP to operate the browser for testing.** Do not manually interact with the browser.

Use the `mcp__chrome-devtools__*` tools to:
- Navigate to the WebUI URL
- Take snapshots of the page state
- Interact with elements (click, fill forms)
- Execute JavaScript in the browser context
- Monitor console messages

Example workflow:
```bash
# 1. Start the server
./restart.sh

# 2. Use chrome-devtools to open and test the WebUI
# (Use mcp__chrome-devtools__navigate_page, mcp__chrome-devtools__take_snapshot, etc.)
```

## File Storage Locations

Agent data is stored in `~/.life/agents/{agentId}/`:
- `sessions/{sessionId}/` - Session histories and LLM logs
- `memory/` - Shared memory files (cross-session)
- `data/` - Agent-specific data files

## Important Implementation Notes

1. **JSONL Format**: Sessions are stored as JSONL (one JSON object per line), not JSON. First line is metadata, subsequent lines are messages.

2. **Tool Context**: Tools receive a `ToolContext` object containing logger and file registry. Use `context.log()` for tool output that should be visible in the UI.

3. **SSE Events**: The QueryEngine yields various event types: `content_block_delta`, `tool_use`, `tool_result`, `compact_complete`, `message_stop`, `error`.

4. **basePath**: When deploying multiple agents on the same port, each agent can have a unique `basePath`. The server injects `window.__BASE_PATH__` into the HTML for frontend use.

5. **Restart Script**: Use `./restart.sh` to stop the server, rebuild WebUI, and restart (useful during development).
