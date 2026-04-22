---
name: Testing Principles
description: Testing workflow principles for the Life Agent project
type: feedback
---

# Testing Principles

## restart.sh 原则

**Always use `restart.sh` to restart the application.**

**Why:** The restart script properly stops existing processes, rebuilds the WebUI, and starts the server cleanly. Manual restarts may leave orphaned processes or skip the WebUI rebuild step.

**How to apply:**
- Before testing any changes: `./restart.sh`
- Don't run `pnpm example` or other commands directly for testing
- The script handles: kill processes → rebuild WebUI → start server → output URL

## Browser Automation 原则

**Always use browser automation to simulate complete workflow testing.**

**Why:** Manual browser testing is inconsistent and misses edge cases. Automated browser testing via chrome-devtools MCP ensures reproducible, complete end-to-end verification.

**How to apply:**
- Use `mcp__chrome-devtools__navigate_page` to open WebUI
- Use `mcp__chrome-devtools__take_snapshot` to verify page state
- Simulate user interactions: click, fill forms, send messages
- Monitor console messages and network requests
- Test complete user journeys, not just individual components

## Testing Workflow

```
1. Make code changes
2. Run ./restart.sh
3. Use chrome-devtools MCP to:
   - Navigate to WebUI
   - Take initial snapshot
   - Interact with elements
   - Verify expected behavior
   - Check console for errors
```
