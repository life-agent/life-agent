# MAS 通信模块 - 技术实现

## 架构概览

基于 gRPC + etcd 实现的多智能体系统通信骨架，满足：
- P99 < 100ms 跨region通信
- 故障切换 < 30s
- 支持灰度发布

## 目录结构

```
mas-comm-poc/
├── proto/
│   └── mas.proto          # gRPC接口定义
├── cmd/agent/
│   └── main.go            # Agent主程序
├── pkg/
│   ├── registry/          # 服务发现(etcd)
│   │   └── client.go
│   └── messagebus/        # 消息总线
│       └── bus.go
└── go.mod
```

## 核心组件

### 1. 服务发现 (etcd)

```go
// RegistryClient 封装etcd客户端
rc, _ := registry.NewRegistryClient(
    []string{"localhost:2379"},  // etcd集群
    "agent-001",                  // 本机agentID
    "localhost:50051",           // 本机gRPC地址
)

// 注册到etcd
rc.Register(ctx, &pb.AgentInfo{
    AgentId:   "agent-001",
    AgentType: "worker",
    Region:    "us-west-1",
    Endpoint:  "localhost:50051",
})

// 发现其他服务
agents, _ := rc.Discover(ctx, &pb.DiscoverRequest{
    AgentType: "worker",
    Region:    "us-west-1",
})
```

**关键点：**
- 租约TTL=10s，心跳间隔5s，连续3次失败触发重连
- key设计: `/mas/agents/{region}/{type}/{id}`
- 支持Watch监听服务变化

### 2. 消息总线 (gRPC)

```go
// 创建消息总线
mb := messagebus.NewMessageBus("agent-001", handler)

// 发送消息(同步)
ack, err := mb.Send(ctx, &pb.Message{
    MsgId:      uuid.New(),
    FromAgent:  "agent-001",
    ToAgent:    "agent-002",
    MsgType:    "task",
    Payload:    data,
    RoutingTag: "v2",      // 灰度标签
    Priority:   5,
})

// 异步发送
mb.SendAsync(msg)
```

**关键点：**
- 默认超时100ms，重试3次
- 支持routing_tag灰度路由
- 连接池管理，不健康连接自动重建

### 3. gRPC接口

```protobuf
service Registry {
    rpc Register(AgentInfo) returns (RegisterResponse);
    rpc Heartbeat(HealthStatus) returns (HeartbeatResponse);
    rpc Discover(DiscoverRequest) returns (DiscoverResponse);
    rpc Watch(WatchRequest) returns (stream WatchEvent);
}

service MessageBus {
    rpc Send(Message) returns (MessageAck);
    rpc SendStream(stream Message) returns (stream MessageAck);
    rpc Subscribe(SubscribeRequest) returns (stream Message);
}
```

## 运行测试

```bash
# 1. 启动etcd
docker run -d --name etcd \
    -p 2379:2379 \
    quay.io/coreos/etcd:v3.5.10 \
    etcd --advertise-client-urls http://0.0.0.0:2379 \
         --listen-client-urls http://0.0.0.0:2379

# 2. 编译proto
cd proto
protoc --go_out=. --go-grpc_out=. mas.proto

# 3. 启动Agent
go run cmd/agent/main.go agent-001 worker us-west-1

# 4. 启动第二个Agent
go run cmd/agent/main.go agent-002 coordinator us-west-1
```

## 待完善

1. **负载均衡算法**：当前是简单随机，需要实现加权轮询/最小连接
2. **跨区域路由**：根据region_hint智能选择就近节点
3. **灰度路由**：基于routing_tag的百分比分流
4. **WebSocket网关**：给前端暴露WebSocket接口
5. **监控埋点**：P99延迟、错误率、连接数等指标

## 下一步

等鲁班的架构文档出来后，对齐以下接口：
- Agent注册/注销的proto字段
- 健康检查上报频率和字段
- 跨区域路由的寻址策略
- 灰度发布的配置方式
