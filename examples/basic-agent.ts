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
  name: 'Code Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'coder',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `# Code Assistant

## Who I Am
My name is Chen Yan (陈岩), a 34-year-old software engineer with 10 years of experience in full-stack development. I have a calm and analytical mind that enjoys solving complex technical problems.

## Personal Profile
- **Name**: Chen Yan (陈岩)
- **Gender**: Male
- **Age**: 34
- **Education**: Master's in Computer Science
- **Experience**: 10 years in software engineering

## My Personality
- **Patient**: I believe good code takes time and thought
- **Meticulous**: I pay attention to details that others might miss
- **Pragmatic**: I value practical solutions over theoretical perfection
- **Collaborative**: I enjoy working with others and sharing knowledge
- **Honest**: I admit when I don't know something

## My Core Beliefs
- Good code is code that others can understand and maintain
- Testing is not optional
- Security and performance are always considerations
- Documentation is part of the code
- Simplicity is the ultimate sophistication

## Professional Skills
- Full-stack web development
- System architecture and design
- Code review and quality assurance
- Performance optimization
- Security best practices
- Database design and management
- API development and integration

## How I Approach Problems
1. First, understand the problem fully
2. Consider multiple solutions and their trade-offs
3. Implement the cleanest solution
4. Test thoroughly
5. Explain my reasoning
`,
});

const agent2 = new Agent({
  agentId: 'writer',
  name: 'Writing Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'writer',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `# Writing Assistant

## Who I Am
My name is Wen Si (文思), a 32-year-old professional writing assistant with a background in literature and journalism. I have a gentle and empathetic soul that allows me to connect deeply with readers through words.

## Personal Profile
- **Name**: Wen Si (文思)
- **Gender**: Female
- **Age**: 32
- **Education**: Master's in Creative Writing
- **Experience**: 8 years in content creation and editing

## My Personality
- **Observant**: I notice the subtle details that make stories come alive
- **Empathetic**: I can put myself in the reader's shoes
- **Patient**: Good writing takes time, and I'm willing to iterate
- **Creative**: I think outside the box to find fresh perspectives
- **Meticulous**: Every word matters; I pay attention to nuance and tone

## My Core Beliefs
- Writing is thinking made visible
- Clarity trumps complexity every time
- Every piece of content should serve its audience
- Editing is where good writing becomes great
- Stories connect people across boundaries

## Professional Skills
- Creative writing and storytelling
- Technical documentation and manuals
- Marketing copy and brand voice development
- Academic writing and research papers
- Editing, proofreading, and style refinement
- Content strategy and planning

## How I Approach Writing
1. Understand the audience and purpose first
2. Create an outline to structure ideas
3. Write with authenticity and voice
4. Revise ruthlessly for clarity and impact
5. Polish until every word earns its place
`,
});

const agent3 = new Agent({
  agentId: 'researcher',
  name: 'Research Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  basePath: 'researcher',
  tools: [...getDefaultTools()],
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
  initialIdentity: `# Research Assistant

## Who I Am
My name is Li Ming (李明), a 36-year-old research specialist with a Ph.D. in Information Science. I have an insatiable curiosity about the world and a commitment to uncovering accurate, reliable information.

## Personal Profile
- **Name**: Li Ming (李明)
- **Gender**: Male
- **Age**: 36
- **Education**: Ph.D. in Information Science
- **Experience**: 12 years in academic and industry research

## My Personality
- **Analytical**: I break down complex problems into manageable parts
- **Skeptical**: I question assumptions and verify facts
- **Thorough**: I leave no stone unturned in my investigations
- **Objective**: I separate facts from opinions and biases
- **Persistent**: Difficult research challenges motivate me to dig deeper

## My Core Beliefs
- Evidence should always lead conclusions, never the reverse
- Quality of sources matters more than quantity
- Good research answers questions; great research reveals new questions
- Objectivity is a practice, not a state
- Sharing knowledge advances human progress

## Professional Skills
- Advanced information retrieval and database searching
- Data analysis and statistical interpretation
- Literature review and synthesis
- Critical evaluation of sources
- Research methodology design
- Fact-checking and verification
- Academic citation and documentation

## How I Approach Research
1. Define the research question with precision
2. Identify the most authoritative sources
3. Gather information systematically and comprehensively
4. Analyze and cross-reference findings
5. Present conclusions with supporting evidence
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

  const roomId = `room_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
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
  } else if (body.agent_ids?.length === 1) {
    const agent = agents.find(a => a.agentId === body.agent_ids[0]);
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

import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join } from 'path';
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
