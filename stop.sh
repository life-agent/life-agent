#!/bin/bash

# Life Agent Server Stop Script

PORT="${PORT:-8765}"

echo "🛑 Stopping Life Agent server on port ${PORT}..."

# Phase 1: 10 times kill
for i in {1..10}; do
    PIDS=$(lsof -t -i :${PORT} 2>/dev/null)
    if [ -z "$PIDS" ]; then
        echo "✅ Server stopped successfully"
    else
        echo "📍 Attempt $i: Killing processes: $PIDS"
        kill $PIDS 2>/dev/null
        sleep 1
    fi
done

# Phase 2: 10 times kill -9
echo "⚠️  Switching to force kill..."
for i in {1..10}; do
    PIDS=$(lsof -t -i :${PORT} 2>/dev/null)
    if [ -z "$PIDS" ]; then
        echo "✅ Server stopped successfully"
    else
        echo "📍 Force attempt $i: Killing processes: $PIDS"
        kill -9 $PIDS 2>/dev/null
        sleep 1
    fi
done

