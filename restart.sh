#!/bin/bash

# Life Agent Server Restart Script
trash .life/agents

# Get the directory where this script is located
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "🔄 Restarting Life Agent server..."

# Ensure MCP config exists with chrome-devtools-mcp
LIFE_DIR="${LIFE_AGENT_ROOT:-$HOME/.life}"
mkdir -p "$LIFE_DIR"

# Create/update mcp.json with chrome-devtools-mcp if package is installed
if [ -f "./node_modules/.bin/chrome-devtools-mcp" ]; then
    MCP_CONFIG="$LIFE_DIR/mcp.json"
    cat > "$MCP_CONFIG" << 'EOF'
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["-y", "chrome-devtools-mcp", "--no-usage-statistics", "--no-performance-crux"]
    }
  }
}
EOF
    echo "🛠️  MCP config updated: chrome-devtools-mcp enabled (29 tools)"
else
    echo "⚠️  chrome-devtools-mcp not found, MCP tools unavailable"
fi

# Kill existing server processes
echo "📍 Stopping existing server..."
pkill -f "tsx.*examples/basic-agent.ts" 2>/dev/null
pkill -f "node.*tsx.*examples" 2>/dev/null

# Wait for processes to stop
sleep 2

# Check if port 8765 is still in use
if lsof -i :8765 >/dev/null 2>&1; then
    echo "⚠️  Port 8765 is still in use, forcing kill..."
    kill -9 $(lsof -t -i :8765) 2>/dev/null
    sleep 1
fi

echo "✅ Server stopped"

# Rebuild WebUI
echo "🔨 Rebuilding WebUI..."
cd "$SCRIPT_DIR/webui"
if ! pnpm build; then
    echo "❌ WebUI build failed!"
    exit 1
fi
cd "$SCRIPT_DIR"

# Start server
echo "🚀 Starting server..."
./node_modules/.bin/tsx examples/basic-agent.ts > /tmp/server.log 2>&1 &
SERVER_PID=$!

# Wait for server to be ready
echo "⏳ Waiting for server to start..."
for i in {1..30}; do
    if grep -q "Server listening" /tmp/server.log 2>/dev/null; then
        echo "✅ Server is ready!"
        echo ""
        echo "📍 WebUI: http://localhost:8765/"
        echo "📍 API:   http://localhost:8765/api"
        echo "📍 Logs:  tail -f /tmp/server.log"
        echo ""
        exit 0
    fi
    sleep 1
done

echo "❌ Server failed to start within 30 seconds"
echo "📋 Last 20 lines of log:"
tail -20 /tmp/server.log
exit 1
