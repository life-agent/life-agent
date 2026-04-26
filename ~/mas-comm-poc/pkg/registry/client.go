package registry

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	clientv3 "go.etcd.io/etcd/client/v3"
	"go.etcd.io/etcd/client/v3/naming/endpoints"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/keepalive"

	pb "mas-comm-poc/proto"
)

const (
	defaultDialTimeout    = 5 * time.Second
	defaultLeaseTTL       = 10 // 秒
	heartbeatInterval     = 5 * time.Second
	maxRetryAttempts      = 3
)

// RegistryClient 封装etcd服务发现客户端
type RegistryClient struct {
	client      *clientv3.Client
	manager     endpoints.Manager
	leaseID     clientv3.LeaseID
	agentID     string
	endpoint    string
	stopCh      chan struct{}
}

// NewRegistryClient 创建registry客户端
func NewRegistryClient(etcdEndpoints []string, agentID, endpoint string) (*RegistryClient, error) {
	cfg := clientv3.Config{
		Endpoints:   etcdEndpoints,
		DialTimeout: defaultDialTimeout,
	}

	client, err := clientv3.New(cfg)
	if err != nil {
		return nil, fmt.Errorf("etcd connect failed: %w", err)
	}

	rc := &RegistryClient{
		client:   client,
		agentID:  agentID,
		endpoint: endpoint,
		stopCh:   make(chan struct{}),
	}

	return rc, nil
}

// Register 注册Agent到etcd
func (r *RegistryClient) Register(ctx context.Context, info *pb.AgentInfo) error {
	// 创建租约
	lease, err := r.client.Grant(ctx, defaultLeaseTTL)
	if err != nil {
		return fmt.Errorf("grant lease failed: %w", err)
	}
	r.leaseID = lease.ID

	// 序列化AgentInfo
	data, err := json.Marshal(info)
	if err != nil {
		return fmt.Errorf("marshal agent info failed: %w", err)
	}

	// key格式: /mas/agents/{region}/{agent_type}/{agent_id}
	key := fmt.Sprintf("/mas/agents/%s/%s/%s", info.Region, info.AgentType, info.AgentId)
	
	_, err = r.client.Put(ctx, key, string(data), clientv3.WithLease(lease.ID))
	if err != nil {
		return fmt.Errorf("put agent info failed: %w", err)
	}

	// 启动心跳保活
	go r.keepalive(ctx)

	return nil
}

// keepalive 自动续约
func (r *RegistryClient) keepalive(ctx context.Context) {
	ticker := time.NewTicker(heartbeatInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ticker.C:
			_, err := r.client.KeepAliveOnce(ctx, r.leaseID)
			if err != nil {
				// 续约失败，尝试重新注册
				// TODO: 重试逻辑和故障切换
			}
		case <-r.stopCh:
			return
		case <-ctx.Done():
			return
		}
	}
}

// Deregister 注销
func (r *RegistryClient) Deregister(ctx context.Context) error {
	close(r.stopCh)
	
	// 撤销租约，自动删除所有关联key
	_, err := r.client.Revoke(ctx, r.leaseID)
	return err
}

// Discover 发现服务
func (r *RegistryClient) Discover(ctx context.Context, req *pb.DiscoverRequest) ([]*pb.AgentInfo, error) {
	// key前缀: /mas/agents/{region}/{agent_type}
	prefix := fmt.Sprintf("/mas/agents/%s/%s", req.Region, req.AgentType)
	if req.Region == "" {
		prefix = "/mas/agents"
	}

	resp, err := r.client.Get(ctx, prefix, clientv3.WithPrefix())
	if err != nil {
		return nil, fmt.Errorf("get agents failed: %w", err)
	}

	var agents []*pb.AgentInfo
	for _, kv := range resp.Kvs {
		var info pb.AgentInfo
		if err := json.Unmarshal(kv.Value, &info); err != nil {
			continue // 跳过格式错误的记录
		}
		// 按标签过滤
		if matchLabels(info.Labels, req.Labels) {
			agents = append(agents, &info)
		}
	}

	return agents, nil
}

// Watch 监听服务变化
func (r *RegistryClient) Watch(ctx context.Context, req *pb.WatchRequest) (clientv3.WatchChan, error) {
	prefix := fmt.Sprintf("/mas/agents/%s", req.Region)
	if req.Region == "" {
		prefix = "/mas/agents"
	}

	ch := r.client.Watch(ctx, prefix, clientv3.WithPrefix())
	return ch, nil
}

// matchLabels 标签匹配
func matchLabels(agentLabels, queryLabels map[string]string) bool {
	if len(queryLabels) == 0 {
		return true
	}
	for k, v := range queryLabels {
		if agentLabels[k] != v {
			return false
		}
	}
	return true
}

// GetGRPCConn 获取到其他Agent的gRPC连接（带连接池）
func (r *RegistryClient) GetGRPCConn(ctx context.Context, endpoint string) (*grpc.ClientConn, error) {
	opts := []grpc.DialOption{
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithKeepaliveParams(keepalive.ClientParameters{
			Time:                10 * time.Second,
			Timeout:             3 * time.Second,
			PermitWithoutStream: true,
		}),
		grpc.WithDefaultServiceConfig(`{"loadBalancingPolicy":"round_robin"}`),
	}

	conn, err := grpc.Dial(endpoint, opts...)
	if err != nil {
		return nil, fmt.Errorf("dial %s failed: %w", endpoint, err)
	}

	return conn, nil
}
