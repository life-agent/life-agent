# MAS通信架构原型说明

## 目标
验证多智能体系统通信架构的核心技术可行性：
- 消息总线模式 vs P2P直连
- etcd服务发现
- gRPC消息传输
- 心跳续约机制

## 核心设计

### 1. 角色定义
- **orchestrator**: 任务调度器，发现worker并分配任务
- **worker**: 工作节点，接收并执行任务
- **router**: (预留)消息路由节点

### 2. 服务发现 (etcd)
```
Key: /mas/services/{role}/{agentID}
Value: {endpoint}|{role}
租约: 10秒TTL，每5秒续约
```

### 3. 消息总线接口
```go
Publish(topic, msg)    // 发布到主题
Subscribe(topic, handler)  // 订阅主题
Register(agent)        // 注册服务
Discover(role)         // 发现节点
```

### 4. 消息格式
```go
Message {
  ID, From, To, Type   // 基础路由信息
  Payload             // 消息体
  Metadata            // 扩展元数据
  Timestamp           // 时间戳
}
```

## 技术选型理由

| 组件 | 选择 | 理由 |
|------|------|------|
| 通信协议 | gRPC | 双向流支持，性能优于HTTP/REST |
| 服务发现 | etcd | 强一致性，Kubernetes标配 |
| 部署模式 | 中心化总线 | 初期可控，后期可演进为混合模式 |
| 语言 | Go | 并发模型适合高吞吐，etcd原生支持 |

## 待验证问题

1. **高可用**: orchestrator单点故障如何处理？
2. **消息可靠性**: 是否需要持久化？重试策略？
3. **水平扩展**: 100+节点时的性能表现？
4. **网络分区**: 脑裂恢复机制？

## 运行方式

```bash
# 启动etcd
docker run -d --name etcd -p 2379:2379 quay.io/coreos/etcd:latest

# 启动orchestrator
AGENT_ID=orch-1 AGENT_ROLE=orchestrator go run main.go

# 启动worker
AGENT_ID=worker-1 AGENT_ROLE=worker go run main.go
```

## 下一步
等鲁班技术架构文档出来后，按架构规范完善proto定义和完整实现。
