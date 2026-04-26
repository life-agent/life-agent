package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"net/http"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"google.golang.org/grpc"
	"google.golang.org/grpc/keepalive"
	pb "mas-comm-poc/proto"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

// AgentSession 表示一个Agent的连接会话
type AgentSession struct {
	AgentID     string
	AgentType   string
	Labels      map[string]string
	grpcStream  pb.GatewayService_StreamServer
	wsConn      *websocket.Conn
	LastHeartbeat time.Time
	mu          sync.RWMutex
}

// Gateway 网关核心结构
type Gateway struct {
	sessions    map[string]*AgentSession // agent_id -> session
	sessionsMu  sync.RWMutex
	etcdClient  *EtcdDiscovery
	grpcServer  *grpc.Server
	httpServer  *http.Server
}

// NewGateway 创建新网关
func NewGateway(etcdEndpoints []string) (*Gateway, error) {
	etcd, err := NewEtcdDiscovery(etcdEndpoints)
	if err != nil {
		return nil, fmt.Errorf("etcd connect failed: %w", err)
	}

	g := &Gateway{
		sessions:   make(map[string]*AgentSession),
		etcdClient: etcd,
	}

	return g, nil
}

// Start 启动网关（gRPC + WebSocket）
func (g *Gateway) Start(grpcPort, wsPort int) error {
	// 启动gRPC服务
	go g.startGRPC(grpcPort)
	
	// 启动WebSocket服务
	go g.startWebSocket(wsPort)

	// 启动心跳检查
	go g.heartbeatChecker()

	log.Printf("Gateway started - gRPC:%d WebSocket:%d", grpcPort, wsPort)
	return nil
}

// startGRPC 启动gRPC服务
func (g *Gateway) startGRPC(port int) {
	opts := []grpc.ServerOption{
		grpc.KeepaliveParams(keepalive.ServerParameters{
			MaxConnectionIdle:     5 * time.Minute,
			MaxConnectionAge:      30 * time.Minute,
			MaxConnectionAgeGrace: 5 * time.Minute,
			Time:                  30 * time.Second,
			Timeout:               10 * time.Second,
		}),
	}

	g.grpcServer = grpc.NewServer(opts...)
	pb.RegisterGatewayServiceServer(g.grpcServer, g)

	addr := fmt.Sprintf(":%d", port)
	lis, err := net.Listen("tcp", addr)
	if err != nil {
		log.Fatalf("gRPC listen failed: %v", err)
	}

	// 注册到etcd
	if err := g.etcdClient.RegisterService("gateway", addr); err != nil {
		log.Printf("etcd register warning: %v", err)
	}

	log.Printf("gRPC server listening on %s", addr)
	if err := g.grpcServer.Serve(lis); err != nil {
		log.Fatalf("gRPC serve failed: %v", err)
	}
}

// Stream 双向流：Agent与网关维持长连接
func (g *Gateway) Stream(stream pb.GatewayService_StreamServer) error {
	ctx := stream.Context()
	
	// 等待第一个消息（注册消息）
	msg, err := stream.Recv()
	if err != nil {
		return err
	}

	if msg.Header == nil || msg.Header.Type != pb.MessageType_AGENT_REGISTER {
		return fmt.Errorf("first message must be AGENT_REGISTER")
	}

	agentID := msg.Header.FromAgent
	agentType := ""
	if reg := msg.GetAgentRegister(); reg != nil && reg.Agent != nil {
		agentType = reg.Agent.AgentType
	}

	// 创建session
	session := &AgentSession{
		AgentID:       agentID,
		AgentType:     agentType,
		Labels:        make(map[string]string),
		grpcStream:    stream,
		LastHeartbeat: time.Now(),
	}

	g.sessionsMu.Lock()
	g.sessions[agentID] = session
	g.sessionsMu.Unlock()

	// 注册到etcd
	if err := g.etcdClient.RegisterAgent(agentID, agentType, ""); err != nil {
		log.Printf("agent register to etcd failed: %v", err)
	}

	log.Printf("Agent connected: %s (type:%s)", agentID, agentType)

	// 发送注册确认
	ack := &pb.Message{
		Header: &pb.MessageHeader{
			Type:      pb.MessageType_AGENT_REGISTER,
			ToAgent:   agentID,
			Timestamp: time.Now().UnixMilli(),
		},
	}
	if err := stream.Send(ack); err != nil {
		log.Printf("send register ack failed: %v", err)
	}

	// 消息处理循环
	for {
		msg, err := stream.Recv()
		if err != nil {
			log.Printf("agent %s disconnected: %v", agentID, err)
			break
		}

		if err := g.handleMessage(session, msg); err != nil {
			log.Printf("handle message error: %v", err)
		}
	}

	// 清理
	g.sessionsMu.Lock()
	delete(g.sessions, agentID)
	g.sessionsMu.Unlock()

	g.etcdClient.UnregisterAgent(agentID)
	log.Printf("Agent disconnected: %s", agentID)

	return nil
}

// handleMessage 处理收到的消息
func (g *Gateway) handleMessage(session *AgentSession, msg *pb.Message) error {
	if msg.Header == nil {
		return fmt.Errorf("message header is nil")
	}

	switch msg.Header.Type {
	case pb.MessageType_HEARTBEAT:
		session.mu.Lock()
		session.LastHeartbeat = time.Now()
		session.mu.Unlock()
		
		// 发送心跳确认
		ack := &pb.Message{
			Header: &pb.MessageHeader{
				Type:      pb.MessageType_HEARTBEAT_ACK,
				ToAgent:   session.AgentID,
				Timestamp: time.Now().UnixMilli(),
			},
			Payload: &pb.Message_HeartbeatAck{
				HeartbeatAck: &pb.HeartbeatAck{
					ServerTime: time.Now().UnixMilli(),
				},
			},
		}
		return session.grpcStream.Send(ack)

	case pb.MessageType_DIRECT, pb.MessageType_BROADCAST:
		return g.routeMessage(msg)

	case pb.MessageType_TASK_ASSIGN, pb.MessageType_TASK_RESULT:
		return g.routeMessage(msg)

	default:
		log.Printf("unknown message type: %v", msg.Header.Type)
	}

	return nil
}

// routeMessage 消息路由
func (g *Gateway) routeMessage(msg *pb.Message) error {
	if msg.Header.ToAgent == "" {
		// 广播
		return g.broadcast(msg)
	}

	// 单播
	g.sessionsMu.RLock()
	session, ok := g.sessions[msg.Header.ToAgent]
	g.sessionsMu.RUnlock()

	if !ok {
		// Agent不在线，可存储到消息队列
		return fmt.Errorf("agent %s not online", msg.Header.ToAgent)
	}

	return session.grpcStream.Send(msg)
}

// broadcast 广播消息
func (g *Gateway) broadcast(msg *pb.Message) error {
	g.sessionsMu.RLock()
	sessions := make([]*AgentSession, 0, len(g.sessions))
	for _, s := range g.sessions {
		sessions = append(sessions, s)
	}
	g.sessionsMu.RUnlock()

	for _, session := range sessions {
		if err := session.grpcStream.Send(msg); err != nil {
			log.Printf("broadcast to %s failed: %v", session.AgentID, err)
		}
	}

	return nil
}

// startWebSocket 启动WebSocket服务
func (g *Gateway) startWebSocket(port int) {
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", g.handleWebSocket)

	g.httpServer = &http.Server{
		Addr:    fmt.Sprintf(":%d", port),
		Handler: mux,
	}

	log.Printf("WebSocket server listening on :%d", port)
	if err := g.httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("WebSocket server failed: %v", err)
	}
}

// handleWebSocket 处理WebSocket连接
func (g *Gateway) handleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Printf("websocket upgrade failed: %v", err)
		return
	}

	agentID := r.URL.Query().Get("agent_id")
	if agentID == "" {
		conn.Close()
		return
	}

	session := &AgentSession{
		AgentID:       agentID,
		wsConn:        conn,
		Labels:        make(map[string]string),
		LastHeartbeat: time.Now(),
	}

	g.sessionsMu.Lock()
	g.sessions[agentID] = session
	g.sessionsMu.Unlock()

	// WebSocket消息循环
	for {
		_, data, err := conn.ReadMessage()
		if err != nil {
			log.Printf("websocket read error: %v", err)
			break
		}

		// TODO: 解析protobuf消息
		log.Printf("ws received: %d bytes", len(data))
	}

	g.sessionsMu.Lock()
	delete(g.sessions, agentID)
	g.sessionsMu.Unlock()
	conn.Close()
}

// heartbeatChecker 心跳检查器
func (g *Gateway) heartbeatChecker() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			now := time.Now()
			g.sessionsMu.Lock()
			for id, session := range g.sessions {
				session.mu.RLock()
				last := session.LastHeartbeat
				session.mu.RUnlock()

				if now.Sub(last) > 90*time.Second {
					log.Printf("agent %s heartbeat timeout, removing", id)
					delete(g.sessions, id)
					g.etcdClient.UnregisterAgent(id)
				}
			}
			g.sessionsMu.Unlock()
		}
	}
}

// Register 单次注册（备用）
func (g *Gateway) Register(ctx context.Context, req *pb.AgentRegister) (*pb.Message, error) {
	return &pb.Message{
		Header: &pb.MessageHeader{
			Type:      pb.MessageType_AGENT_REGISTER,
			Timestamp: time.Now().UnixMilli(),
		},
	}, nil
}

// Unregister 单次注销（备用）
func (g *Gateway) Unregister(ctx context.Context, req *pb.AgentUnregister) (*pb.Message, error) {
	g.sessionsMu.Lock()
	delete(g.sessions, req.AgentId)
	g.sessionsMu.Unlock()
	
	g.etcdClient.UnregisterAgent(req.AgentId)
	
	return &pb.Message{
		Header: &pb.MessageHeader{
			Type:      pb.MessageType_AGENT_UNREGISTER,
			Timestamp: time.Now().UnixMilli(),
		},
	}, nil
}

func main() {
	gateway, err := NewGateway([]string{"localhost:2379"})
	if err != nil {
		log.Fatalf("gateway init failed: %v", err)
	}

	if err := gateway.Start(50051, 8080); err != nil {
		log.Fatalf("gateway start failed: %v", err)
	}

	// 阻塞主线程
	select {}
}
