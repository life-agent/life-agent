package messagebus

import (
	"context"
	"fmt"
	"sync"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	pb "mas-comm-poc/proto"
)

const (
	defaultSendTimeout    = 100 * time.Millisecond // P99目标
	maxRetryAttempts      = 3
	retryBackoff          = 50 * time.Millisecond
	streamBufferSize      = 100
)

// MessageBus 消息总线实现
type MessageBus struct {
	mu          sync.RWMutex
	agentID     string
	conns       map[string]*grpc.ClientConn  // agentID -> conn
	subscribers map[string]chan *pb.Message  // agentID -> msg channel
	
	onMessage   func(*pb.Message) error
}

// NewMessageBus 创建消息总线
func NewMessageBus(agentID string, handler func(*pb.Message) error) *MessageBus {
	return &MessageBus{
		agentID:     agentID,
		conns:       make(map[string]*grpc.ClientConn),
		subscribers: make(map[string]chan *pb.Message),
		onMessage:   handler,
	}
}

// Send 发送单条消息
func (mb *MessageBus) Send(ctx context.Context, msg *pb.Message) (*pb.MessageAck, error) {
	if msg.Ttl == 0 {
		msg.Ttl = 30 // 默认30秒
	}

	// 根据routing_tag选择目标（灰度路由）
	targetAgent := mb.selectTarget(msg)
	if targetAgent == "" {
		return nil, fmt.Errorf("no target agent available")
	}

	// 获取或创建连接
	conn, err := mb.getOrCreateConn(targetAgent)
	if err != nil {
		return nil, err
	}

	client := pb.NewMessageBusClient(conn)
	
	// 带超时的发送
	ctx, cancel := context.WithTimeout(ctx, defaultSendTimeout)
	defer cancel()

	ack, err := client.Send(ctx, msg)
	if err != nil {
		// 重试逻辑
		return mb.retrySend(ctx, msg, targetAgent)
	}

	return ack, nil
}

// retrySend 重试发送
func (mb *MessageBus) retrySend(ctx context.Context, msg *pb.Message, targetAgent string) (*pb.MessageAck, error) {
	for i := 0; i < maxRetryAttempts; i++ {
		time.Sleep(retryBackoff * time.Duration(i+1))
		
		// 重新获取连接（可能已重建）
		conn, err := mb.getOrCreateConn(targetAgent)
		if err != nil {
			continue
		}

		client := pb.NewMessageBusClient(conn)
		ctx, cancel := context.WithTimeout(ctx, defaultSendTimeout)
		ack, err := client.Send(ctx, msg)
		cancel()
		
		if err == nil {
			return ack, nil
		}
	}
	
	return nil, fmt.Errorf("send failed after %d retries", maxRetryAttempts)
}

// SendAsync 异步发送（不等待ack）
func (mb *MessageBus) SendAsync(msg *pb.Message) {
	go func() {
		ctx := context.Background()
		_, _ = mb.Send(ctx, msg)
	}()
}

// selectTarget 根据消息选择目标Agent
func (mb *MessageBus) selectTarget(msg *pb.Message) string {
	// 1. 如果指定了to_agent，直接返回
	if msg.ToAgent != "" {
		return msg.ToAgent
	}

	// 2. 根据region_hint选择就近节点
	// TODO: 集成负载均衡算法

	// 3. 根据routing_tag做灰度路由
	// TODO: 实现百分比路由

	return "" // 返回空表示需要广播或负载均衡
}

// getOrCreateConn 获取或创建gRPC连接
func (mb *MessageBus) getOrCreateConn(agentID string) (*grpc.ClientConn, error) {
	mb.mu.RLock()
	conn, exists := mb.conns[agentID]
	mb.mu.RUnlock()

	if exists {
		// 检查连接状态
		if mb.isHealthy(conn) {
			return conn, nil
		}
		// 不健康，关闭旧连接
		conn.Close()
	}

	// 创建新连接
	mb.mu.Lock()
	defer mb.mu.Unlock()

	// 双重检查
	if conn, exists := mb.conns[agentID]; exists {
		return conn, nil
	}

	// TODO: 从registry获取agent endpoint
	endpoint := mb.getAgentEndpoint(agentID)
	if endpoint == "" {
		return nil, fmt.Errorf("agent %s endpoint not found", agentID)
	}

	newConn, err := grpc.Dial(endpoint, grpc.WithInsecure())
	if err != nil {
		return nil, err
	}

	mb.conns[agentID] = newConn
	return newConn, nil
}

// isHealthy 检查连接健康状态
func (mb *MessageBus) isHealthy(conn *grpc.ClientConn) bool {
	state := conn.GetState()
	return state == grpc.Ready || state == grpc.Idle
}

// getAgentEndpoint 从服务发现获取agent地址
func (mb *MessageBus) getAgentEndpoint(agentID string) string {
	// TODO: 调用registry查询
	return ""
}

// Subscribe 订阅消息
func (mb *MessageBus) Subscribe(msgTypes []string) chan *pb.Message {
	ch := make(chan *pb.Message, streamBufferSize)
	
	mb.mu.Lock()
	mb.subscribers[mb.agentID] = ch
	mb.mu.Unlock()
	
	return ch
}

// Unsubscribe 取消订阅
func (mb *MessageBus) Unsubscribe() {
	mb.mu.Lock()
	if ch, exists := mb.subscribers[mb.agentID]; exists {
		close(ch)
		delete(mb.subscribers, mb.agentID)
	}
	mb.mu.Unlock()
}

// Broadcast 广播消息到所有订阅者
func (mb *MessageBus) Broadcast(msg *pb.Message) {
	mb.mu.RLock()
	defer mb.mu.RUnlock()

	for _, ch := range mb.subscribers {
		select {
		case ch <- msg:
		default:
			// channel满，丢弃消息
		}
	}
}

// Close 关闭所有连接
func (mb *MessageBus) Close() {
	mb.mu.Lock()
	defer mb.mu.Unlock()

	for _, conn := range mb.conns {
		conn.Close()
	}
	mb.conns = make(map[string]*grpc.ClientConn)
}
