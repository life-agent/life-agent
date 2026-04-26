package websocket

import (
	"context"
	"fmt"
	"log"
	"math"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"google.golang.org/protobuf/proto"
	
	pb "mas/pb"
)

// 配置参数
const (
	HeartbeatInterval   = 30 * time.Second  // 心跳间隔
	HeartbeatTimeout    = 90 * time.Second  // 心跳超时
	SessionRetention    = 300 * time.Second // 会话保留时间
	ReconnectMinBackoff = 1 * time.Second   // 最小退避时间
	ReconnectMaxBackoff = 30 * time.Second  // 最大退避时间
	WriteTimeout        = 10 * time.Second  // 写超时
	ReadTimeout         = 60 * time.Second  // 读超时
)

// WebSocketUpgrader 配置
var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

// ConnState 连接状态
type ConnState int32

const (
	ConnStateConnecting ConnState = iota
	ConnStateConnected
	ConnStateReconnecting
	ConnStateClosing
	ConnStateClosed
)

// AgentSession WebSocket会话
type AgentSession struct {
	AgentID        string
	AgentType      string
	Labels         map[string]string
	Endpoint       string  // gRPC端点地址
	
	// WebSocket连接
	wsConn         *websocket.Conn
	connMu         sync.RWMutex
	state          int32  // ConnState
	
	// 心跳管理
	lastHeartbeat  int64  // 原子操作，Unix毫秒
	heartbeatSeq   int64  // 心跳序号
	heartbeatMu    sync.Mutex
	
	// 重连管理
	reconnectCount int32  // 重连次数
	backoffTime    time.Duration
	
	// 消息通道
	sendCh         chan *pb.Message  // 待发送消息
	recvCh         chan *pb.Message  // 已接收消息
	
	// 会话控制
	ctx            context.Context
	cancel         context.CancelFunc
	wg             sync.WaitGroup
	
	// 消息处理器
	handler        MessageHandler
	
	// 网关引用
	gateway        *Gateway
}

// MessageHandler 消息处理函数类型
type MessageHandler func(*AgentSession, *pb.Message) error

// NewAgentSession 创建新会话
func NewAgentSession(agentID, agentType string, gateway *Gateway, handler MessageHandler) *AgentSession {
	ctx, cancel := context.WithCancel(context.Background())
	
	return &AgentSession{
		AgentID:     agentID,
		AgentType:   agentType,
		Labels:      make(map[string]string),
		state:       int32(ConnStateConnecting),
		sendCh:      make(chan *pb.Message, 100),
		recvCh:      make(chan *pb.Message, 100),
		ctx:         ctx,
		cancel:      cancel,
		handler:     handler,
		gateway:     gateway,
		backoffTime: ReconnectMinBackoff,
	}
}

// State 获取当前连接状态
func (s *AgentSession) State() ConnState {
	return ConnState(atomic.LoadInt32(&s.state))
}

// setState 设置连接状态
func (s *AgentSession) setState(state ConnState) {
	atomic.StoreInt32(&s.state, int32(state))
}

// IsConnected 是否已连接
func (s *AgentSession) IsConnected() bool {
	return s.State() == ConnStateConnected
}

// Connect 建立WebSocket连接
func (s *AgentSession) Connect(wsURL string) error {
	s.connMu.Lock()
	defer s.connMu.Unlock()

	if s.State() != ConnStateConnecting && s.State() != ConnStateReconnecting {
		return fmt.Errorf("invalid state for connect: %v", s.State())
	}

	dialer := websocket.Dialer{
		HandshakeTimeout: 10 * time.Second,
		ReadBufferSize:   1024,
		WriteBufferSize:  1024,
	}

	conn, _, err := dialer.Dial(wsURL, nil)
	if err != nil {
		return fmt.Errorf("websocket dial failed: %w", err)
	}

	s.wsConn = conn
	s.setState(ConnStateConnected)
	atomic.StoreInt64(&s.lastHeartbeat, time.Now().UnixMilli())
	atomic.StoreInt32(&s.reconnectCount, 0)
	s.backoffTime = ReconnectMinBackoff

	// 启动读写goroutine
	s.wg.Add(2)
	go s.readLoop()
	go s.writeLoop()

	// 启动心跳
	s.wg.Add(1)
	go s.heartbeatLoop()

	log.Printf("[%s] WebSocket connected to %s", s.AgentID, wsURL)
	return nil
}

// Accept 接受WebSocket连接（服务端模式）
func (s *AgentSession) Accept(w http.ResponseWriter, r *http.Request) error {
	s.connMu.Lock()
	defer s.connMu.Unlock()

	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return fmt.Errorf("websocket upgrade failed: %w", err)
	}

	s.wsConn = conn
	s.setState(ConnStateConnected)
	atomic.StoreInt64(&s.lastHeartbeat, time.Now().UnixMilli())

	// 启动读写goroutine
	s.wg.Add(2)
	go s.readLoop()
	go s.writeLoop()

	// 启动心跳
	s.wg.Add(1)
	go s.heartbeatLoop()

	// 启动超时检查
	s.wg.Add(1)
	go s.timeoutChecker()

	log.Printf("[%s] WebSocket connection accepted", s.AgentID)
	return nil
}

// readLoop 读取循环
func (s *AgentSession) readLoop() {
	defer s.wg.Done()

	for {
		select {
		case <-s.ctx.Done():
			return
		default:
		}

		s.connMu.RLock()
		conn := s.wsConn
		s.connMu.RUnlock()

		if conn == nil {
			time.Sleep(100 * time.Millisecond)
			continue
		}

		// 设置读超时
		conn.SetReadDeadline(time.Now().Add(ReadTimeout))
		
		msgType, data, err := conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure) {
				log.Printf("[%s] websocket read error: %v", s.AgentID, err)
			}
			// 触发重连
			s.handleDisconnect()
			return
		}

		if msgType != websocket.BinaryMessage {
			continue // 只处理二进制消息
		}

		// 解析protobuf消息
		var msg pb.Message
		if err := proto.Unmarshal(data, &msg); err != nil {
			log.Printf("[%s] proto unmarshal error: %v", s.AgentID, err)
			continue
		}

		// 更新心跳时间
		if msg.Header != nil && msg.Header.Type == pb.MessageType_HEARTBEAT {
			atomic.StoreInt64(&s.lastHeartbeat, time.Now().UnixMilli())
			// 发送心跳确认
			s.SendHeartbeatAck()
		} else {
			// 交给处理器
			if s.handler != nil {
				if err := s.handler(s, &msg); err != nil {
					log.Printf("[%s] message handler error: %v", s.AgentID, err)
				}
			}
		}
	}
}

// writeLoop 写入循环
func (s *AgentSession) writeLoop() {
	defer s.wg.Done()

	ticker := time.NewTicker(HeartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-s.ctx.Done():
			return

		case msg := <-s.sendCh:
			s.connMu.RLock()
			conn := s.wsConn
			s.connMu.RUnlock()

			if conn == nil {
				log.Printf("[%s] connection not ready, dropping message", s.AgentID)
				continue
			}

			data, err := proto.Marshal(msg)
			if err != nil {
				log.Printf("[%s] proto marshal error: %v", s.AgentID, err)
				continue
			}

			conn.SetWriteDeadline(time.Now().Add(WriteTimeout))
			if err := conn.WriteMessage(websocket.BinaryMessage, data); err != nil {
				log.Printf("[%s] websocket write error: %v", s.AgentID, err)
				s.handleDisconnect()
				return
			}

		case <-ticker.C:
			// 定时发送心跳
			s.SendHeartbeat()
		}
	}
}

// heartbeatLoop 心跳循环（备用，定时检测）
func (s *AgentSession) heartbeatLoop() {
	defer s.wg.Done()

	ticker := time.NewTicker(HeartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
			s.SendHeartbeat()
		}
	}
}

// timeoutChecker 超时检测（服务端模式）
func (s *AgentSession) timeoutChecker() {
	defer s.wg.Done()

	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-s.ctx.Done():
			return
		case <-ticker.C:
			last := atomic.LoadInt64(&s.lastHeartbeat)
			elapsed := time.Since(time.UnixMilli(last))
			
			if elapsed > HeartbeatTimeout {
				log.Printf("[%s] heartbeat timeout (%.1fs), disconnecting", s.AgentID, elapsed.Seconds())
				s.handleDisconnect()
				return
			}
		}
	}
}

// SendHeartbeat 发送心跳
func (s *AgentSession) SendHeartbeat() {
	seq := atomic.AddInt64(&s.heartbeatSeq, 1)
	
	msg := &pb.Message{
		Header: &pb.MessageHeader{
			MessageId: fmt.Sprintf("hb-%d", seq),
			Type:      pb.MessageType_HEARTBEAT,
			FromAgent: s.AgentID,
			Timestamp: time.Now().UnixMilli(),
		},
		Payload: &pb.Message_Heartbeat{
			Heartbeat: &pb.Heartbeat{
				Sequence: seq,
				Agent: &pb.AgentInfo{
					AgentId:   s.AgentID,
					AgentType: s.AgentType,
				},
			},
		},
	}

	select {
	case s.sendCh <- msg:
	default:
		log.Printf("[%s] send channel full, dropping heartbeat", s.AgentID)
	}
}

// SendHeartbeatAck 发送心跳确认
func (s *AgentSession) SendHeartbeatAck() {
	msg := &pb.Message{
		Header: &pb.MessageHeader{
			Type:      pb.MessageType_HEARTBEAT_ACK,
			ToAgent:   s.AgentID,
			Timestamp: time.Now().UnixMilli(),
		},
		Payload: &pb.Message_HeartbeatAck{
			HeartbeatAck: &pb.HeartbeatAck{
				ServerTime: time.Now().UnixMilli(),
			},
		},
	}

	select {
	case s.sendCh <- msg:
	default:
		log.Printf("[%s] send channel full, dropping heartbeat ack", s.AgentID)
	}
}

// SendMessage 发送消息
func (s *AgentSession) SendMessage(msg *pb.Message) error {
	if !s.IsConnected() {
		return fmt.Errorf("connection not ready")
	}

	select {
	case s.sendCh <- msg:
		return nil
	case <-time.After(5 * time.Second):
		return fmt.Errorf("send timeout")
	}
}

// handleDisconnect 处理断开连接
func (s *AgentSession) handleDisconnect() {
	s.connMu.Lock()
	if s.State() == ConnStateClosing || s.State() == ConnStateClosed {
		s.connMu.Unlock()
		return
	}
	s.setState(ConnStateReconnecting)
	
	if s.wsConn != nil {
		s.wsConn.Close()
		s.wsConn = nil
	}
	s.connMu.Unlock()

	// 增加重连计数
	count := atomic.AddInt32(&s.reconnectCount, 1)
	log.Printf("[%s] disconnected, reconnect count: %d", s.AgentID, count)

	// 如果是服务端模式，不重连，直接关闭
	if s.gateway != nil {
		// 服务端模式，通知网关清理
		if s.gateway.sessionManager != nil {
			s.gateway.sessionManager.RemoveSession(s.AgentID)
		}
		s.Close()
		return
	}

	// 客户端模式，启动重连
	go s.reconnectLoop()
}

// reconnectLoop 重连循环（指数退避）
func (s *AgentSession) reconnectLoop() {
	for {
		select {
		case <-s.ctx.Done():
			return
		default:
		}

		// 计算退避时间
		backoff := s.calculateBackoff()
		log.Printf("[%s] reconnecting in %.1fs...", s.AgentID, backoff.Seconds())
		
		select {
		case <-s.ctx.Done():
			return
		case <-time.After(backoff):
		}

		// 尝试重连
		// TODO: 需要知道网关地址
		wsURL := fmt.Sprintf("ws://localhost:8080/ws?agent_id=%s", s.AgentID)
		if err := s.Connect(wsURL); err != nil {
			log.Printf("[%s] reconnect failed: %v", s.AgentID, err)
			continue
		}

		log.Printf("[%s] reconnected successfully", s.AgentID)
		return
	}
}

// calculateBackoff 计算退避时间（指数退避）
func (s *AgentSession) calculateBackoff() time.Duration {
	count := atomic.LoadInt32(&s.reconnectCount)
	
	// 指数退避: min * 2^count，但不超过max
	backoff := float64(ReconnectMinBackoff) * math.Pow(2, float64(count-1))
	if backoff > float64(ReconnectMaxBackoff) {
		backoff = float64(ReconnectMaxBackoff)
	}
	
	// 添加随机抖动，避免惊群
	jitter := time.Duration(backoff * 0.1)
	backoff = backoff + float64(jitter)
	
	return time.Duration(backoff)
}

// Close 关闭会话
func (s *AgentSession) Close() error {
	s.setState(ConnStateClosing)
	s.cancel()

	s.connMu.Lock()
	if s.wsConn != nil {
		s.wsConn.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""))
		s.wsConn.Close()
		s.wsConn = nil
	}
	s.connMu.Unlock()

	s.wg.Wait()
	s.setState(ConnStateClosed)
	
	log.Printf("[%s] session closed", s.AgentID)
	return nil
}

// SessionManager 会话管理器
type SessionManager struct {
	sessions     map[string]*AgentSession
	sessionsMu   sync.RWMutex
	retentionMap map[string]time.Time // 保留会话的过期时间
	retentionMu  sync.RWMutex
}

// NewSessionManager 创建会话管理器
func NewSessionManager() *SessionManager {
	sm := &SessionManager{
		sessions:     make(map[string]*AgentSession),
		retentionMap: make(map[string]time.Time),
	}
	go sm.cleanupLoop()
	return sm
}

// AddSession 添加会话
func (sm *SessionManager) AddSession(session *AgentSession) {
	sm.sessionsMu.Lock()
	sm.sessions[session.AgentID] = session
	sm.sessionsMu.Unlock()

	// 从保留列表移除
	sm.retentionMu.Lock()
	delete(sm.retentionMap, session.AgentID)
	sm.retentionMu.Unlock()
}

// GetSession 获取会话
func (sm *SessionManager) GetSession(agentID string) (*AgentSession, bool) {
	sm.sessionsMu.RLock()
	session, ok := sm.sessions[agentID]
	sm.sessionsMu.RUnlock()
	return session, ok
}

// RemoveSession 移除会话（保留一段时间）
func (sm *SessionManager) RemoveSession(agentID string) {
	sm.sessionsMu.Lock()
	session, ok := sm.sessions[agentID]
	if ok && session != nil {
		delete(sm.sessions, agentID)
	}
	sm.sessionsMu.Unlock()

	if ok {
		// 加入保留列表
		sm.retentionMu.Lock()
		sm.retentionMap[agentID] = time.Now().Add(SessionRetention)
		sm.retentionMu.Unlock()
		
		log.Printf("[%s] session removed, will retain for %v", agentID, SessionRetention)
	}
}

// IsInRetention 检查会话是否在保留期内
func (sm *SessionManager) IsInRetention(agentID string) bool {
	sm.retentionMu.RLock()
	expireTime, ok := sm.retentionMap[agentID]
	sm.retentionMu.RUnlock()
	
	if !ok {
		return false
	}
	
	return time.Now().Before(expireTime)
}

// cleanupLoop 清理循环
func (sm *SessionManager) cleanupLoop() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			now := time.Now()
			
			// 清理过期的保留会话
			sm.retentionMu.Lock()
			for agentID, expireTime := range sm.retentionMap {
				if now.After(expireTime) {
					delete(sm.retentionMap, agentID)
					log.Printf("[%s] retention period expired", agentID)
				}
			}
			sm.retentionMu.Unlock()
		}
	}
}

// GetAllSessions 获取所有活跃会话
func (sm *SessionManager) GetAllSessions() []*AgentSession {
	sm.sessionsMu.RLock()
	sessions := make([]*AgentSession, 0, len(sm.sessions))
	for _, s := range sm.sessions {
		sessions = append(sessions, s)
	}
	sm.sessionsMu.RUnlock()
	return sessions
}
