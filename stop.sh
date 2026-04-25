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
    fi
fi

# Wait for port to be released (max 5 seconds)
for i in {1..10}; do
    if ! lsof -i :${PORT} >/dev/null 2>&1; then
        echo "✅ Server stopped successfully"
        exit 0
    fi
    sleep 2
done

# Check if original PIDs are gone (might be a new server started)
if [ -n "$PIDS" ]; then
    for PID in "${PID_ARRAY[@]}"; do
        if kill -0 "$PID" 2>/dev/null; then
            echo "❌ Process $PID still exists after kill -9"
            exit 1
        fi
    done
    echo "✅ Original processes stopped (port may have new listener)"
    exit 0
fi

echo "✅ Server stopped successfully"
