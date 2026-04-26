// MAS通信原型 - 消息总线架构验证
// 目标：验证gRPC + etcd服务发现的可行性

package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	clientv3 "go.etcd.io/etcd/client/v3"
	"google.golang.org/grpc"
	"google.golang.org/grpc/keepalive"
)

const (
	serviceName = "mas-agent"
	leaseTTL    = 10 // 服务注册租约秒数
)

// Agent 表示一个智能体节点
type Agent struct {
	ID       string
	Role     string // orchestrator, worker, router
	Endpoint string
	eClient  *clientv3.Client
}

// MessageBus 消息总线接口 - 核心通信抽象
type MessageBus interface {
	Publish(ctx context.Context, topic string, msg *Message) error
	Subscribe(ctx context.Context, topic string, handler Handler) error
	Register(agent *Agent) error
	Discover(role string) ([]Agent, error)
}

// Message 标准消息格式
type Message struct {
	ID        string            `json:"id"`
	From      string            `json:"from"`
	To        string            `json:"to"`
	Type      string            `json:"type"` // task, result, heartbeat, control
	Payload   []byte            `json:"payload"`
	Metadata  map[string]string `json:"metadata"`
	Timestamp int64             `json:"timestamp"`
}

type Handler func(msg *Message) error

func main() {
	// 解析启动参数
	agentID := os.Getenv("AGENT_ID")
	if agentID == "" {
		agentID = fmt.Sprintf("agent-%d", time.Now().Unix())
	}
	role := os.Getenv("AGENT_ROLE")
	if role == "" {
		role = "worker"
	}
	etcdEndpoints := os.Getenv("ETCD_ENDPOINTS")
	if etcdEndpoints == "" {
		etcdEndpoints = "localhost:2379"
	}

	log.Printf("[Agent] Starting %s as %s, connecting to etcd: %s", agentID, role, etcdEndpoints)

	// 初始化etcd客户端
	etcdClient, err := clientv3.New(clientv3.Config{
		Endpoints:   []string{etcdEndpoints},
		DialTimeout: 5 * time.Second,
	})
	if err != nil {
		log.Fatalf("[Agent] Failed to connect etcd: %v", err)
	}
	defer etcdClient.Close()

	// 创建Agent实例
	agent := &Agent{
		ID:       agentID,
		Role:     role,
		Endpoint: fmt.Sprintf("localhost:%d", 50051),
		eClient:  etcdClient,
	}

	// 注册到服务发现
	if err := registerService(agent); err != nil {
		log.Fatalf("[Agent] Service registration failed: %v", err)
	}

	// 启动gRPC服务
	go startGRPCServer(agent)

	// 启动心跳续约
	go keepAliveLease(agent)

	// 如果是orchestrator，启动任务调度
	if role == "orchestrator" {
		go taskScheduler(agent)
	}

	// 等待中断信号
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig

	log.Printf("[Agent] %s shutting down gracefully", agentID)
}

// registerService 将agent注册到etcd
func registerService(agent *Agent) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 创建租约
	lease, err := agent.eClient.Grant(ctx, leaseTTL)
	if err != nil {
		return fmt.Errorf("grant lease failed: %w", err)
	}

	// 注册服务 key: /mas/services/{role}/{id}
	key := fmt.Sprintf("/mas/services/%s/%s", agent.Role, agent.ID)
	value := fmt.Sprintf("%s|%s", agent.Endpoint, agent.Role)

	_, err = agent.eClient.Put(ctx, key, value, clientv3.WithLease(lease.ID))
	if err != nil {
		return fmt.Errorf("put service failed: %w", err)
	}

	// 保存租约ID用于续约
	agent.eClient.Watcher.Watch(ctx, key)

	log.Printf("[Agent] Registered: %s = %s (lease: %d)", key, value, lease.ID)
	return nil
}

// keepAliveLease 自动续约
func keepAliveLease(agent *Agent) {
	// 简化实现：定期重新注册
	ticker := time.NewTicker(time.Duration(leaseTTL/2) * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		if err := registerService(agent); err != nil {
			log.Printf("[Agent] Re-registration failed: %v", err)
		}
	}
}

// startGRPCServer 启动gRPC服务
func startGRPCServer(agent *Agent) {
	// TODO: 实现完整的gRPC服务
	// 包含：
	// - SendMessage: 点对点消息
	// - Broadcast: 广播消息
	// - StreamMessages: 流式消息接收

	log.Printf("[Agent] gRPC server would start on %s", agent.Endpoint)

	// 占位实现
	kp := keepalive.ServerParameters{
		MaxConnectionIdle:     15 * time.Minute,
		MaxConnectionAge:      30 * time.Minute,
		MaxConnectionAgeGrace: 5 * time.Minute,
		Time:                  5 * time.Minute,
		Timeout:               1 * time.Minute,
	}

	_ = grpc.NewServer(grpc.KeepaliveParams(kp))

	// 实际实现需要定义proto和service实现
	select {}
}

// taskScheduler 任务调度器（orchestrator角色）
func taskScheduler(agent *Agent) {
	ticker := time.NewTicker(10 * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		// 发现可用的worker节点
		workers, err := discoverWorkers(agent)
		if err != nil {
			log.Printf("[Orchestrator] Discover workers failed: %v", err)
			continue
		}

		log.Printf("[Orchestrator] Found %d workers", len(workers))

		// 简单的负载均衡：轮询分配任务
		for i, worker := range workers {
			log.Printf("[Orchestrator] Would assign task to worker[%d]: %s at %s",
				i, worker.ID, worker.Endpoint)
		}
	}
}

// discoverWorkers 从etcd发现worker节点
func discoverWorkers(agent *Agent) ([]Agent, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	resp, err := agent.eClient.Get(ctx, "/mas/services/worker", clientv3.WithPrefix())
	if err != nil {
		return nil, err
	}

	var workers []Agent
	for _, kv := range resp.Kvs {
		// key: /mas/services/worker/{id}, value: {endpoint}|{role}
		id := string(kv.Key)
		parts := splitValue(string(kv.Value))
		if len(parts) >= 2 {
			workers = append(workers, Agent{
				ID:       id,
				Endpoint: parts[0],
				Role:     parts[1],
			})
		}
	}

	return workers, nil
}

func splitValue(s string) []string {
	// 简单分割 endpoint|role
	var parts []string
	current := ""
	for _, c := range s {
		if c == '|' {
			parts = append(parts, current)
			current = ""
		} else {
			current += string(c)
		}
	}
	parts = append(parts, current)
	return parts
}
