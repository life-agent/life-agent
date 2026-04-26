package gateway

import (
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"go.uber.org/zap"
)

const (
	// Heartbeat config from product-spec.md
	HeartbeatInterval   = 30 * time.Second
	HeartbeatTimeout    = 90 * time.Second
	MaxReconnectBackoff = 30 * time.Second
	MinReconnectBackoff = 1 * time.Second
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool { return true },
}

// WebSocketGateway manages WebSocket connections with heartbeat & reconnection
type WebSocketGateway struct {
	logger     *zap.Logger
	clients    map[string]*ClientConn
	mu         sync.RWMutex
	msgHandler func(agentID string, msg []byte) error
}

// ClientConn represents a WebSocket connection for an agent
type ClientConn struct {
	AgentID          string
	Conn             *websocket.Conn
	Gateway          *WebSocketGateway
	LastHeartbeat    time.Time
	ReconnectAttempt int
	mu               sync.Mutex
	done             chan struct{}
}

// NewWebSocketGateway creates a new gateway instance
func NewWebSocketGateway(logger *zap.Logger) *WebSocketGateway {
	return &WebSocketGateway{
		logger:  logger,
		clients: make(map[string]*ClientConn),
	}
}

// SetMessageHandler sets the handler for incoming messages
func (g *WebSocketGateway) SetMessageHandler(handler func(agentID string, msg []byte) error) {
	g.msgHandler = handler
}

// HandleWebSocket upgrades HTTP to WebSocket and manages the connection
func (g *WebSocketGateway) HandleWebSocket(w http.ResponseWriter, r *http.Request, agentID string) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		g.logger.Error("websocket upgrade failed", zap.Error(err))
		return
	}

	client := &ClientConn{
		AgentID:       agentID,
		Conn:          conn,
		Gateway:       g,
		LastHeartbeat: time.Now(),
		done:          make(chan struct{}),
	}

	g.registerClient(client)

	g.logger.Info("agent connected", zap.String("agent_id", agentID))

	// Start goroutines
	go client.readPump()
	go client.heartbeatChecker()
}

// SendToAgent sends a message to a specific agent
func (g *WebSocketGateway) SendToAgent(agentID string, msg []byte) error {
	g.mu.RLock()
	client, exists := g.clients[agentID]
	g.mu.RUnlock()

	if !exists {
		return fmt.Errorf("agent %s not connected", agentID)
	}

	return client.send(msg)
}

// Broadcast sends a message to all connected agents
func (g *WebSocketGateway) Broadcast(msg []byte) {
	g.mu.RLock()
	clients := make([]*ClientConn, 0, len(g.clients))
	for _, c := range g.clients {
		clients = append(clients, c)
	}
	g.mu.RUnlock()

	for _, client := range clients {
		if err := client.send(msg); err != nil {
			g.logger.Warn("broadcast failed", zap.String("agent_id", client.AgentID), zap.Error(err))
		}
	}
}

// GetConnectedAgents returns list of connected agent IDs
func (g *WebSocketGateway) GetConnectedAgents() []string {
	g.mu.RLock()
	agents := make([]string, 0, len(g.clients))
	for id := range g.clients {
		agents = append(agents, id)
	}
	g.mu.RUnlock()
	return agents
}

func (g *WebSocketGateway) registerClient(c *ClientConn) {
	g.mu.Lock()
	// Close existing connection if any (reconnection scenario)
	if old, exists := g.clients[c.AgentID]; exists {
		old.close()
	}
	g.clients[c.AgentID] = c
	g.mu.Unlock()
}

func (g *WebSocketGateway) unregisterClient(c *ClientConn) {
	g.mu.Lock()
	if g.clients[c.AgentID] == c {
		delete(g.clients, c.AgentID)
	}
	g.mu.Unlock()
}

// readPump handles incoming messages from WebSocket
func (c *ClientConn) readPump() {
	defer func() {
		c.Gateway.unregisterClient(c)
		c.close()
	}()

	c.Conn.SetReadLimit(65536)
	c.Conn.SetPongHandler(func(string) error {
		c.mu.Lock()
		c.LastHeartbeat = time.Now()
		c.ReconnectAttempt = 0 // Reset on successful pong
		c.mu.Unlock()
		return nil
	})

	for {
		_, msg, err := c.Conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				c.Gateway.logger.Warn("websocket error", zap.String("agent_id", c.AgentID), zap.Error(err))
			}
			break
		}

		// Handle ping/heartbeat
		if string(msg) == "ping" {
			c.send([]byte("pong"))
			c.mu.Lock()
			c.LastHeartbeat = time.Now()
			c.mu.Unlock()
			continue
		}

		// Process business message
		if c.Gateway.msgHandler != nil {
			if err := c.Gateway.msgHandler(c.AgentID, msg); err != nil {
				c.Gateway.logger.Error("msg handler failed", zap.String("agent_id", c.AgentID), zap.Error(err))
			}
		}
	}
}

// heartbeatChecker monitors connection health
func (c *ClientConn) heartbeatChecker() {
	ticker := time.NewTicker(HeartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			c.mu.Lock()
			lastHB := c.LastHeartbeat
			c.mu.Unlock()

			if time.Since(lastHB) > HeartbeatTimeout {
				c.Gateway.logger.Warn("heartbeat timeout", zap.String("agent_id", c.AgentID))
				c.close()
				return
			}

			// Send ping
			if err := c.Conn.WriteControl(websocket.PingMessage, []byte{}, time.Now().Add(10*time.Second)); err != nil {
				c.Gateway.logger.Warn("ping failed", zap.String("agent_id", c.AgentID), zap.Error(err))
			}

		case <-c.done:
			return
		}
	}
}

// send sends a message safely
func (c *ClientConn) send(msg []byte) error {
	c.mu.Lock()
	defer c.mu.Unlock()

	if c.Conn == nil {
		return fmt.Errorf("connection closed")
	}

	return c.Conn.WriteMessage(websocket.BinaryMessage, msg)
}

// close closes the connection
func (c *ClientConn) close() {
	c.mu.Lock()
	if c.Conn != nil {
		c.Conn.Close()
		c.Conn = nil
	}
	c.mu.Unlock()

	close(c.done)
}

// GetReconnectBackoff calculates backoff duration with exponential strategy
func GetReconnectBackoff(attempt int) time.Duration {
	backoff := MinReconnectBackoff * (1 << attempt)
	if backoff > MaxReconnectBackoff {
		backoff = MaxReconnectBackoff
	}
	// Add jitter: 0-1s random
	return backoff + time.Duration(time.Now().UnixNano()%1e9)
}
