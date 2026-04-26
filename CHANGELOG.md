# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]

### Added
- Multi-agent chat system with Room-based architecture
- Self-introduction deduplication in group chats
- MCP (Model Context Protocol) support for browser automation
- File-based locking for concurrent agent access
- Real-time streaming message broadcast

### Fixed
- Agent repetition issue - agents no longer repeat self-introductions
- Message echo chamber behavior
- Improved system prompts to prevent redundant responses

## [0.1.0] - 2024-04-26

### Added
- Initial release of Life Agent SDK
- Core Agent class with tool-calling capabilities
- QueryEngine for LLM interaction loop
- Session management with persistent storage
- WebUI with React frontend
- Built-in tools: bash, file-read, file-write, file-edit, grep, glob
- Memory system with automatic extraction
- Context compaction for long conversations
- Multi-agent Room support (Phase 2)
- Fastify-based HTTP server with SSE streaming
