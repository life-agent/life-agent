package main

import (
	"context"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"google.golang.org/grpc"

	pb "mas-comm-poc/proto"
	"mas-comm-poc/pkg/registry"
	"mas-comm-poc/pkg/messagebus"
)

// AgentServer gRPC服务实现
type AgentServer struct {
	pb.UnimplementedRegistryServer
	pb.UnimplementedMessageBusServer

	agentID     string
	agentType   string
	region      string
	endpoint    string
	
	registry    *registry.RegistryClient
	msgBus      *messagebus.MessageBus
	
	healthy     bool
	tasks       int32
}

func NewAgentServer(agentID, agentType, region, etcdEndpoint string) (*AgentServer, error) {
	// 计算本机gRPC监听地址
	port := 50051 + len(agentID) // 简单计算避免冲突
	endpoint := fmt.Sprintf("localhost:%d", port)

	server := &AgentServer{
		agentID:   agentID,
		agentType: agentType,
		region:    region,
		endpoint:  endpoint,
		healthy:   true,
	}

	// 初始化消息总线
	server.msgBus = messagebus.NewMessageBus(agentID, server.handleMessage)

	// 初始化服务发现
	registryClient, err := registry.NewRegistryClient(
		[]string{etcdEndpoint},
		agentID,
		endpoint,
	)
	if err != nil {
		return nil, fmt.Errorf("init registry failed: %w", err)
	}
	server.registry = registryClient

	return server, nil
}

func (s *AgentServer) handleMessage(msg *pb.Message) error {
	log.Printf("[%s] received message: %s from %s", s.agentID, msg.MsgId, msg.FromAgent)
	// TODO: 根据msg_type分发处理
	return nil
}

// Register 实现registry服务
func (s *AgentServer) Register(ctx context.Context, info *pb.AgentInfo) (*pb.RegisterResponse, error) {
	err := s.registry.Register(ctx, info)
	if err != nil {
		return nil, err
	}
	return &pb.RegisterResponse{
		Success: true,
		TtlSeconds: 10,
	}, nil
}

func (s *AgentServer) Heartbeat(ctx context.Context, status *pb.HealthStatus) (*pb.HeartbeatResponse, error) {
	// 更新本地状态
	s.healthy = status.Healthy
	s.tasks = status.ActiveTasks
	
	return &pb.HeartbeatResponse{Success: true}, nil
}

func (s *AgentServer) Deregister(ctx context.Context, info *pb.AgentInfo) (*pb.DeregisterResponse, error) {
	err := s.registry.Deregister(ctx)
	return &pb.DeregisterResponse{Success: err == nil}, nil
}

func (s *AgentServer) Discover(ctx context.Context, req *pb.DiscoverRequest) (*pb.DiscoverResponse, error) {
	agents, err := s.registry.Discover(ctx, req)
	if err != nil {
		return nil, err
	}
	return &pb.DiscoverResponse{Agents: agents}, nil
}

func (s *AgentServer) Watch(req *pb.WatchRequest, stream pb.Registry_WatchServer) error {
	// TODO: 实现watch流
	return nil
}

// Send 实现MessageBus服务
func (s *AgentServer) Send(ctx context.Context, msg *pb.Message) (*pb.MessageAck, error) {
	// 处理接收到的消息
	err := s.handleMessage(msg)
	if err != nil {
		return &pb.MessageAck{
			MsgId:   msg.MsgId,
			Success: false,
			Error:   err.Error(),
		}, nil
	}
	
	return &pb.MessageAck{
		MsgId:   msg.MsgId,
		Success: true,
	}, nil
}

func (s *AgentServer) SendStream(stream pb.MessageBus_SendStreamServer) error {
	for {
		msg, err := stream.Recv()
		if err != nil {
			return err
		}
		
		err = s.handleMessage(msg)
		ack := &pb.MessageAck{
			MsgId:   msg.MsgId,
			Success: err == nil,
			Error:   "",
		}
		if err != nil {
			ack.Error = err.Error()
		}
		
		if err := stream.Send(ack); err != nil {
			return err
		}
	}
}

func (s *AgentServer) Subscribe(req *pb.SubscribeRequest, stream pb.MessageBus_SubscribeServer) error {
	ch := s.msgBus.Subscribe(req.MsgTypes)
	defer s.msgBus.Unsubscribe()
	
	for msg := range ch {
		if err := stream.Send(msg); err != nil {
			return err
		}
	}
	return nil
}

// Start 启动gRPC服务
func (s *AgentServer) Start() error {
	lis, err := net.Listen("tcp", s.endpoint)
	if err != nil {
		return fmt.Errorf("failed to listen: %w", err)
	}

	grpcServer := grpc.NewServer()
	pb.RegisterRegistryServer(grpcServer, s)
	pb.RegisterMessageBusServer(grpcServer, s)

	log.Printf("Agent [%s] starting on %s", s.agentID, s.endpoint)
	
	return grpcServer.Serve(lis)
}

// RegisterSelf 注册自己到服务发现
func (s *AgentServer) RegisterSelf(ctx context.Context) error {
	info := &pb.AgentInfo{
		AgentId:   s.agentID,
		AgentType: s.agentType,
		Region:    s.region,
		Endpoint:  s.endpoint,
		Labels:    map[string]string{"version": "1.0"},
		Capacity:  100,
	}
	return s.registry.Register(ctx, info)
}

func main() {
	if len(os.Args) < 4 {
		fmt.Println("Usage: agent <agent-id> <agent-type> <region> [etcd-endpoint]")
		os.Exit(1)
	}

	agentID := os.Args[1]
	agentType := os.Args[2]
	region := os.Args[3]
	etcdEndpoint := "localhost:2379"
	if len(os.Args) > 4 {
		etcdEndpoint = os.Args[4]
	}

	server, err := NewAgentServer(agentID, agentType, region, etcdEndpoint)
	if err != nil {
		log.Fatalf("Failed to create agent: %v", err)
	}

	// 注册到etcd
	ctx := context.Background()
	if err := server.RegisterSelf(ctx); err != nil {
		log.Fatalf("Failed to register: %v", err)
	}
	log.Printf("Agent [%s] registered to etcd", agentID)

	// 优雅退出
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		if err := server.Start(); err != nil {
			log.Fatalf("Failed to start server: %v", err)
		}
	}()

	// 等待退出信号
	<-sigCh
	log.Printf("Agent [%s] shutting down...", agentID)
	
	// 注销
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	server.registry.Deregister(ctx)
}
