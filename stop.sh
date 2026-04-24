#!/bin/bash

# Life Agent Server Stop Script

PORT="${PORT:-8765}"

echo "🛑 Stopping Life Agent server on port ${PORT}..."

# Find and kill processes using the port (handle multiple PIDs)
PIDS=$(lsof -t -i :${PORT} 2>/dev/null)

if [ -n "$PIDS" ]; then
    # Convert to array to handle multiple PIDs
    read -ra PID_ARRAY <<< "$PIDS"
    echo "📍 Found ${#PID_ARRAY[@]} process(es): ${PID_ARRAY[*]}, stopping..."

    # Try graceful kill first
    for PID in "${PID_ARRAY[@]}"; do
        kill -15 "$PID" 2>/dev/null
    done
    sleep 2

    # Force kill any still running
    STILL_RUNNING=()
    for PID in "${PID_ARRAY[@]}"; do
        if kill -0 "$PID" 2>/dev/null; then
            STILL_RUNNING+=("$PID")
        fi
    done

    if [ ${#STILL_RUNNING[@]} -gt 0 ]; then
        echo "⚠️  ${#STILL_RUNNING[@]} process(es) still running, forcing kill..."
        for PID in "${STILL_RUNNING[@]}"; do
            kill -9 "$PID" 2>/dev/null
        done
        sleep 1
    fi
fi

# Verify port is released
if lsof -i :${PORT} >/dev/null 2>&1; then
    echo "❌ Failed to stop server on port ${PORT}"
    exit 1
fi

echo "✅ Server stopped successfully"
