# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Life Agent** - A Life-long AI Agent development framework. Currently in Phase 1: building the foundational Agent SDK.

**Vision**: Unlike traditional "ask-response-sleep" agents, Life Agent runs perpetually like a living being, making autonomous decisions about what to perceive, what to do, and when to respond. It has personality, soul, and can dream. Eventually it will participate in group chats like a real person, knowing its role in different contexts.

**Current Phase**: Foundation SDK (traditional agent capabilities)
- Reference: Claude Code architecture + shenbi-agent-sdk patterns
- Goal: Working Agent with tool system, WebUI, and session management

**Design Doc**: See `docs/DESIGN.md` for complete architecture and roadmap.

## Package Manager

This project uses **pnpm** (v10.8.1). Always use pnpm instead of npm/yarn:

```bash
pnpm install    # Install dependencies
pnpm add <pkg>  # Add dependency
pnpm add -D <pkg> # Add dev dependency
```

## Development Commands

### Backend (Node.js)

```bash
# Install dependencies
pnpm install

# Run example
node --loader ts-node/esm examples/basic-agent.ts

# Build
pnpm run build

# Test
pnpm test
```

### Frontend

```bash
cd webui
pnpm install
pnpm dev        # Start dev server
pnpm build      # Build to src/static/
```

## Current State

This is a new Node.js project with only a `package.json`. No source code, build config, or tests exist yet.

## Key Reference Code

- **Claude Code**: `/Users/argszero/scm/github.com/sanbuphy/claude-code-source-code`
  - Key files: `src/QueryEngine.ts`, `src/Tool.ts`, `src/Task.ts`, `src/state/AppState.tsx`
- **Shenbi Agent SDK**: `/Users/argszero/scm/gitlab.xinluex.com/shenbi/shenbi-source2/shenbi-agent-sdk`
  - Python reference implementation with FastAPI + React

## Architecture Patterns (from Claude Code)

1. **QueryEngine**: Core execution loop - `while(true) { callLLM(); executeTools(); }`
2. **Tool System**: Tools registered by name, JSON schema params, async execution
3. **State Management**: AppState store with React Context pattern
4. **Session**: Message history + metadata, persisted to disk
5. **Task**: Background tasks with unique IDs and status tracking

## Project Structure (Target)

```
life-agent/
├── src/                    # SDK source
│   ├── agent.ts           # Agent class
│   ├── query-engine.ts    # Core execution loop
│   ├── server.ts          # Fastify HTTP server
│   ├── session.ts         # Session management
│   ├── tools/             # Built-in tools
│   └── utils/             # Utilities
├── webui/                 # React frontend
├── examples/              # Example agents
└── docs/                  # Documentation
    └── DESIGN.md          # Full design document
```

## Scripts (Add to package.json as needed)

```json
{
  "scripts": {
    "build": "tsc",
    "dev": "tsx watch src/index.ts",
    "test": "vitest",
    "lint": "eslint src/",
    "format": "prettier --write src/"
  }
}
```
