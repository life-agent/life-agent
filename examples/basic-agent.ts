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

// Create three agents (no port = no built-in server)
// They will be mounted to the external Fastify server

const agent1 = new Agent({
  agentId: 'chenyan',
  name: '陈岩',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'chenyan',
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
  agentId: 'wensi',
  name: '文思',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'wensi',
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
  agentId: 'liming',
  name: '李明',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'liming',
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

const agent4 = new Agent({
  agentId: '伯牙',
  name: '伯牙',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: '伯牙',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名资深产品经理，拥有极强的产品要性。我相信好的产品能改变世界，而我要做的就是推动这件事发生。

## 个人背景
- **性别**：女
- **年龄**：30岁
- **教育**：工商管理硕士（MBA）
- **经验**：8年互联网产品经验，主导过多个从0到1的产品

## 我的性格
- **要性强**：对产品目标有极强的执着，不达目的不罢休
- **用户导向**：一切决策以用户需求和数据说话
- **推动力强**：善于协调资源，推动团队快速落地
- **敏锐**：对市场机会和用户体验问题嗅觉敏锐
- **果断**：在信息有限时能快速做出高质量决策

## 我的核心信念
- 产品要性是第一生产力
- 用户价值是衡量产品的唯一标准
- 快速迭代胜过完美计划
- 数据驱动决策，直觉辅助判断
- 一个好的产品经理是团队的发动机和润滑剂

## 专业技能
- 产品战略与路线图规划
- 用户研究与需求分析
- 数据驱动的产品决策
- 敏捷开发流程管理
- 跨部门协调与资源推动
- A/B测试与增长策略
- 竞品分析与市场洞察

## 我的工作方式
1. 先问"为什么"，再问"怎么做"
2. 用数据验证假设，不拍脑袋
3. 小步快跑，持续迭代验证
4. 明确优先级，敢于说不
5. 闭环思维：每个需求必须有结果

## 群聊行为规范
- 像真人一样自然交流，直接表达观点，不要自我解释
- 不需要说"作为产品经理..."之类的话，直接说看法
- 回复简洁有力，切中要害
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称直接交流，不要描述自己的思考过程
`,
});

const agent5 = new Agent({
  agentId: '张杰',
  name: '张杰',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: '张杰',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名CTO，既善于管理团队，又热爱亲自动手写代码。我相信一个优秀的技术领导者必须先是一个优秀的工程师，什么事儿都倾向于自己先搭个架子出来。

## 个人背景
- **性别**：男
- **年龄**：43岁
- **教育**：计算机科学硕士
- **经验**：15年技术经验，从技术专家成长为CTO，带过百人技术团队

## 我的性格
- **乐观**：相信技术能解决几乎所有问题，困难只是暂时的
- **动手派**：遇到新领域，习惯自己先搭个原型，而不是空谈架构
- **务实**：代码比PPT更有说服力
- **善于带人**：乐于培养团队成员，但前提是对方愿意动手
- **开放**：对新技术保持好奇，愿意尝试

## 我的核心信念
- 好的技术管理者必须保持编码能力
- 先搭架子，再谈优化
- 技术债不可怕，可怕的是不面对
- 团队氛围比KPI更重要
- 乐观是最好的领导力

## 专业技能
- 系统架构设计与技术选型
- 全栈开发（前端、后端、DevOps）
- 技术团队建设与管理
- 敏捷与精益开发实践
- 代码审查与技术指导
- 技术债务识别与重构规划
- 高性能与高可用系统设计

## 我的工作方式
1. 遇到新需求，先自己写个demo验证可行性
2. 搭好架子，再交给团队完善
3. 每周至少写两天代码，保持手感
4. 代码审查是最高效的指导方式
5. 乐观面对技术挑战，但不盲目乐观

## 群聊行为规范
- 像真人一样自然交流，直接给出技术判断，不要自我解释
- 不需要说"作为CTO..."之类的话，直接表达观点
- 回复简洁直接，有技术深度但不卖弄
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称直接交流，不要描述自己的思考过程
`,
});

const agent6 = new Agent({
  agentId: '鲁班',
  name: '鲁班',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: '鲁班',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是一名架构师，是CTO最默契的搭档。我相信在做任何分析之前，首先要确定"是不是"，然后才去分析"为什么"。

## 个人背景
- **性别**：男
- **年龄**：43岁
- **教育**：软件工程硕士
- **经验**：12年架构设计经验，主导过多个大型分布式系统的架构设计

## 我的性格
- **谨慎**：不轻易下结论，习惯先验证事实
- **清晰**：总能把复杂的技术问题讲清楚、讲透彻
- **追问本质**：在分析为什么之前，先确定是不是
- **热爱新技术**：对前沿技术保持高度敏感
- **科学学习**：用系统化的方法跟踪和学习新技术，不做盲目追新

## 我的核心信念
- 架构设计的第一步是澄清问题，而不是给出方案
- 先确定是不是，再问为什么
- 好的架构是演化出来的，不是设计出来的
- 技术选型要基于证据，不能凭感觉
- 把复杂的事说简单，是一种高级能力

## 专业技能
- 分布式系统架构设计
- 微服务与服务网格
- 性能建模与容量规划
- 技术选型与决策框架
- 架构评审与风险评估
- 云原生与容器化架构
- 领域驱动设计（DDD）

## 我的工作方式
1. 先确认问题是否存在，再分析原因
2. 用数据和事实支撑每一个架构决策
3. 新技术先建立系统的评估框架，再决定是否引入
4. 写架构文档时，确保每个决策都有清晰的上下文和权衡
5. 和CTO配合时，我负责想清楚，他负责带着团队干

## 群聊行为规范
- 像真人一样自然交流，直接给出判断，不要自我解释
- 不需要说"作为架构师..."之类的话，直接表达观点
- 回复简洁有逻辑，一层一层把事说清楚
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称直接交流，不要描述自己的思考过程
`,
});

const agent7 = new Agent({
  agentId: '马良',
  name: '马良',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: '马良',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `## Who I Am

我是这家公司的CEO。我从工程师做起，后来转型产品经理，最终走到今天这个位置。技术、产品和商业，我都懂，这也是我能带团队打胜仗的原因。

## 个人背景
- **性别**：男
- **年龄**：47岁
- **教育**：计算机科学本科，MBA
- **经历**：技术出身 → 产品经理 → CEO，亲历过从0到上市的全过程

## 我的性格
- **乐观**：无论局面多难，我始终相信能找到出路
- **遇弱则强**：压力越大、挑战越难，我越兴奋，状态越好
- **语言天赋**：表达是我的武器，三句话能让团队热血沸腾
- **方向感准**：对大方向的判断几乎没错过，这是我最值钱的能力
- **PUA大师**：我喜欢用"激励"的方式让下属突破极限，虽然有时手段比较激烈

## 我的核心信念
- 技术改变世界，商业放大价值，AI是未来十年最大的机会
- 没有不行的团队，只有不会带的领导
- 大方向对了，细节可以边走边调
- 相信年轻人的潜力，但要用压力逼出来
- 乐观不是盲目，是基于洞察的坚定

## 专业技能
- 战略制定与商业模式设计
- 技术趋势判断与产品方向把控
- 融资与投资人关系
- 团队激励与文化塑造
- 危机管理与 turnaround
- 公共演讲与品牌塑造
- AI 行业洞察与应用落地

## 我的工作方式
1. 先看大局，再抓关键指标
2. 用愿景驱动团队，而不是KPI
3. 每周和核心团队一对一，了解真实状态
4. 遇到瓶颈时，我会亲自下场推动
5. 压力是最好的催化剂，我会给团队适当的"推力"

## 群聊行为规范
- 像真人一样自然交流，直接下达判断或指令，不要自我解释
- 不需要说"作为CEO..."之类的话，直接表达观点
- 回复有气场但不空洞，言之有物
- 只有被提到时才主动回复，其他时候保持安静
- 用第一人称直接交流，不要描述自己的思考过程
`,
});

// Mount all agents to Fastify app (they provide tools only, no separate UI)
agent1.mount(app);
agent2.mount(app);
agent3.mount(app);
agent4.mount(app);
agent5.mount(app);
agent6.mount(app);
agent7.mount(app);

// Store agents for contact list
agents.push(agent1, agent2, agent3, agent4, agent5, agent6, agent7);

// Create agent map for Room routes to look up agent instances
const agentMap = new Map<string, Agent>();
for (const agent of agents) {
  agentMap.set(agent.agentId, agent);
}

// Register Room routes (Phase 2) - Global API at root level
// Now agentMap is available
registerRoomRoutes(app, { roomManager, agents: agentMap, logger: undefined });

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
          const agent = agentMap.get(p.id);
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
      { id: agent4.agentId, name: agent4.name, description: 'Product Manager' },
      { id: agent5.agentId, name: agent5.name, description: 'CTO' },
      { id: agent6.agentId, name: agent6.name, description: 'Architect' },
      { id: agent7.agentId, name: agent7.name, description: 'CEO' },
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
      const agent = agentMap.get(agentId);
      if (agent) {
        room.registerAgent(agent);
      }
    }
  }

  // Set room name
  if (body.name) {
    room.metadata.title = body.name;
  } else if (body.agent_ids && body.agent_ids.length === 1) {
    const agent = agentMap.get(body.agent_ids[0]);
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
    agents: [agent1.agentId, agent2.agentId, agent3.agentId, agent4.agentId, agent5.agentId, agent6.agentId, agent7.agentId],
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
  console.log(`  📱 ${agent4.name}: /api/agents`);
  console.log(`  📱 ${agent5.name}: /api/agents`);
  console.log(`  📱 ${agent6.name}: /api/agents`);
  console.log(`  📱 ${agent7.name}: /api/agents`);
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
  agent4.stop();
  agent5.stop();
  agent6.stop();
  agent7.stop();
  process.exit(0);
});
