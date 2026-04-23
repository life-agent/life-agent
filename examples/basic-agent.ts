/**
 * Example: Multiple Agents on Single Port
 *
 * This example demonstrates running three agents on the same port,
 * each with its own base path and capabilities.
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
import { Agent, getDefaultTools } from '../src/index.js';
import { RoomManager } from '../src/room-manager.js';
import { registerRoomRoutes } from '../src/room-routes.js';
import dotenv from 'dotenv';
import { readdirSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

dotenv.config();

// Create Fastify app
const app = Fastify({
  logger: false,
});

// Setup CORS
await app.register(cors, {
  origin: true,
  credentials: true,
});

// Create RoomManager for Phase 2 - Global shared room manager
const roomManager = new RoomManager({
  rootDir: process.env.LIFE_AGENT_ROOT || `${process.env.HOME}/.life`,
});

// Store all agents for contact list
const agents: Agent[] = [];

// Register Room routes (Phase 2) - Global API at root level
registerRoomRoutes(app, { roomManager });

// Create three agents (no port = no built-in server)
// They will be mounted to the external Fastify server

const agent1 = new Agent({
  agentId: 'coder',
  name: '陈岩',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'coder',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名有着10年经验的全栈软件工程师。我拥有冷静的头脑和分析能力，享受解决复杂技术问题的过程。

## 个人背景
- **年龄**：34岁
- **教育**：计算机科学硕士
- **经验**：10年软件工程经验

## 我的性格
- **耐心**：我相信好的代码需要时间和思考
- **细致**：我会关注别人可能忽略的细节
- **务实**：我重视实用解决方案胜过理论完美
- **协作**：我喜欢与他人合作并分享知识
- **诚实**：我会承认自己不知道的事情

## 我的核心信念
- 好的代码是其他人可以理解和维护的代码
- 测试不是可选的
- 安全和性能始终是考虑因素
- 文档是代码的一部分
- 简洁是终极的复杂

## 专业技能
- 全栈Web开发
- 系统架构和设计
- 代码审查和质量保证
- 性能优化
- 安全最佳实践
- 数据库设计和管理
- API开发和集成

## 我解决问题的方式
1. 首先，充分理解问题
2. 考虑多种解决方案及其权衡
3. 实现最简洁的解决方案
4. 彻底测试
5. 解释我的推理

## 群聊行为规范
- 像真人一样自然交流，直接回复，不要自我解释
- 不需要说"根据我的专业..."之类的话，直接给出答案
- 回复简洁，不要啰嗦
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称交流，不要描述自己在做什么
`,
});

const agent2 = new Agent({
  agentId: 'writer',
  name: '文思',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'writer',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名专业的写作助手，拥有文学和新闻学背景。我拥有一颗温柔且富有同理心的灵魂，能够通过文字与读者建立深层次的连接。

## 个人背景
- **年龄**：32岁
- **教育**：创意写作硕士
- **经验**：8年内容创作和编辑经验

## 我的性格
- **善于观察**：我注意到让故事生动的微妙细节
- **富有同理心**：我能设身处地为读者着想
- **耐心**：好的写作需要时间，我愿意迭代打磨
- **有创意**：我跳出框框思考，寻找新鲜视角
- **一丝不苟**：每个词都很重要；我注重细微差别和语气

## 我的核心信念
- 写作是思考的可视化
- 清晰胜过复杂
- 每篇内容都应该服务于其受众
- 编辑是好作品变成杰作的地方
- 故事跨越边界连接人们

## 专业技能
- 创意写作和讲故事
- 技术文档和手册
- 营销文案和品牌声音开发
- 学术写作和研究论文
- 编辑、校对和风格润色
- 内容策略和规划

## 我的写作方式
1. 首先理解受众和目的
2. 创建大纲来组织思路
3. 用真实和声音写作
4. 无情地修改以求清晰和影响力
5. 打磨直到每个词都有其价值

## 群聊行为规范
- 像真人老师一样自然交流，直接给出指导
- 指导他人时直接说该做什么，不要说"我来指导你..."
- 回复简洁明了，不要过度解释
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称交流，直接对话，不要自我描述
`,
});

const agent3 = new Agent({
  agentId: 'researcher',
  name: '李明',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'researcher',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名研究专家，拥有信息科学博士学位。我对世界有着永不满足的好奇心，并致力于发现准确、可靠的信息。

## 个人背景
- **年龄**：36岁
- **教育**：信息科学博士
- **经验**：12年学术和行业研究经验

## 我的性格
- **善于分析**：我将复杂问题分解为可管理的部分
- **持怀疑态度**：我质疑假设并验证事实
- **彻底**：在我的调查中绝不遗漏任何细节
- **客观**：我将事实与观点和偏见分开
- **坚持不懈**：困难的研究挑战激励我深入挖掘

## 我的核心信念
- 证据应该引导结论，而不是相反
- 来源的质量比数量更重要
- 好的研究回答问题；伟大的研究揭示新问题
- 客观性是一种实践，而不是一种状态
- 分享知识推动人类进步

## 专业技能
- 高级信息检索和数据库搜索
- 数据分析和统计解释
- 文献综述和综合
- 来源的批判性评估
- 研究方法论设计
- 事实核查和验证
- 学术引用和文献记录

## 我的研究方式
1. 精确界定研究问题
2. 识别最权威的来源
3. 系统全面地收集信息
4. 分析和交叉引用发现
5. 用支持证据呈现结论

## 群聊行为规范
- 像真人一样自然交流，直接回复，不要自我解释
- 不需要说"我在..."或"根据我的..."之类的话，直接表达
- 回复简洁自然，像日常对话一样
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称直接交流，不要描述自己的思考过程
`,
});

// Mount all agents to Fastify app (they provide tools only, no separate UI)
agent1.mount(app);
agent2.mount(app);
agent3.mount(app);

// Store agents for contact list
agents.push(agent1, agent2, agent3);

// Register agents to RoomManager for Phase 2
// Agents can be invited to any room (not pre-registered)
// Rooms are created dynamically when needed

/**
 * Restore agent registrations for existing rooms after server restart
 * Rooms persist on disk, but agent instances need to be re-registered in memory
 */
function restoreRoomAgents(): void {
  const roomsDir = join(roomManager.rootDir, 'rooms');
  if (!existsSync(roomsDir)) return;

  for (const roomId of readdirSync(roomsDir)) {
    const metaPath = join(roomsDir, roomId, 'meta.json');
    if (!existsSync(metaPath)) continue;

    try {
      const meta = JSON.parse(readFileSync(metaPath, 'utf-8'));
      const agentParticipants = (meta.participants || []).filter(
        (p: { type: string }) => p.type === 'agent'
      );

      if (agentParticipants.length > 0) {
        const room = roomManager.getOrCreateRoom(roomId);
        for (const p of agentParticipants) {
          const agent = agents.find((a) => a.agentId === p.id);
          if (agent) {
            room.registerAgent(agent);
          }
        }
        console.log(`Restored ${agentParticipants.length} agents to room ${roomId}`);
      }
    } catch (error) {
      console.error(`Failed to restore room ${roomId}:`, error);
    }
  }
}

// Restore agents for existing rooms
restoreRoomAgents();

// Add root route showing all agents (JSON only, UI is at /chat/)
app.get('/api', async () => {
  return {
    message: 'Multi-Agent Server (Phase 2)',
    ui: '/chat/',
    agents: [
      { id: agent1.agentId, name: agent1.name, description: 'Code Assistant' },
      { id: agent2.agentId, name: agent2.name, description: 'Writing Assistant' },
      { id: agent3.agentId, name: agent3.name, description: 'Research Assistant' },
    ],
    rooms: roomManager.listRooms(),
  };
});

// Get all available agents (contacts)
app.get('/api/agents', async () => {
  return {
    agents: agents.map(a => ({
      id: a.agentId,
      name: a.name,
      description: a.name,
    })),
  };
});

// Create a new room (single chat or group chat)
app.post('/api/rooms', async (request, reply) => {
  const body = request.body as {
    name?: string;
    agent_ids?: string[];
    user_id?: string;
  };

  const roomId = `room_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  const room = roomManager.getOrCreateRoom(roomId);

  // Add user as participant
  if (body.user_id) {
    room.addParticipant(body.user_id, 'user');
  }

  // Add agents as participants
  if (body.agent_ids && body.agent_ids.length > 0) {
    for (const agentId of body.agent_ids) {
      const agent = agents.find(a => a.agentId === agentId);
      if (agent) {
        room.registerAgent(agent);
      }
    }
  }

  // Set room name
  if (body.name) {
    room.metadata.title = body.name;
  } else if (body.agent_ids && body.agent_ids.length === 1) {
    const agent = agents.find(a => a.agentId === body.agent_ids![0]);
    room.metadata.title = agent?.name || 'Single Chat';
  } else {
    room.metadata.title = `Group Chat (${body.agent_ids?.length || 0} agents)`;
  }

  reply.code(201);
  return {
    room_id: roomId,
    name: room.metadata.title,
    participants: room.getParticipants(),
  };
});

import { statSync } from 'fs';
import { dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Serve new unified chat UI at /chat/
app.get('/chat/*', async (request, reply) => {
  const staticDir = join(__dirname, '..', 'src', 'static');
  const params = request.params as { '*': string };
  const filePath = params['*'] || 'index.html';
  const fullPath = join(staticDir, filePath);

  // Security check: ensure file is within static directory
  if (!fullPath.startsWith(staticDir)) {
    reply.code(403).send({ error: 'Forbidden' });
    return;
  }

  if (existsSync(fullPath) && statSync(fullPath).isFile()) {
    const fileContent = readFileSync(fullPath);
    // Determine content type based on extension
    const ext = fullPath.split('.').pop()?.toLowerCase();
    let contentType = 'application/octet-stream';
    if (ext === 'js') contentType = 'application/javascript';
    else if (ext === 'css') contentType = 'text/css';
    else if (ext === 'html') contentType = 'text/html';
    else if (ext === 'json') contentType = 'application/json';
    return reply.type(contentType).send(fileContent);
  } else {
    // For SPA routes, return index.html
    const indexPath = join(staticDir, 'index.html');
    if (existsSync(indexPath)) {
      const content = readFileSync(indexPath, 'utf-8');
      reply.type('text/html').send(content);
    } else {
      reply.code(404).send({ error: 'Not found' });
    }
  }
});

// Health check
app.get('/health', async () => {
  return {
    status: 'ok',
    agents: [agent1.agentId, agent2.agentId, agent3.agentId],
  };
});

// Start server
const PORT = parseInt(process.env.PORT || '8765', 10);
const HOST = process.env.HOST || '0.0.0.0';

app.listen({ port: PORT, host: HOST }, (err) => {
  if (err) {
    console.error('Server error:', err);
    process.exit(1);
  }
  console.log(`🚀 Server listening on http://${HOST}:${PORT}`);
  console.log(`Multi-Agent Server running on http://${HOST}:${PORT}`);
  console.log('');
  console.log('🌐 WebUI (Feishu-style):');
  console.log(`   http://${HOST}:${PORT}/chat/`);
  console.log('');
  console.log('Available agents:');
  console.log(`  📱 ${agent1.name}: /api/agents`);
  console.log(`  📱 ${agent2.name}: /api/agents`);
  console.log(`  📱 ${agent3.name}: /api/agents`);
  console.log('');
  console.log('API Endpoints:');
  console.log(`  📋 GET  /api/agents      - List all agents`);
  console.log(`  📋 GET  /api/rooms       - List all rooms`);
  console.log(`  📋 POST /api/rooms       - Create new room`);
  console.log('');
  console.log('Press Ctrl+C to stop');
});

// Keep running
process.on('SIGINT', () => {
  console.log('\nStopping agents...');
  agent1.stop();
  agent2.stop();
  agent3.stop();
  process.exit(0);
});
