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

// Create RoomManager for Phase 2
const roomManager = new RoomManager({
  rootDir: process.env.LIFE_AGENT_ROOT || `${process.env.HOME}/.life`,
});

// Register Room routes (Phase 2)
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
});

// Mount all agents to Fastify app
agent1.mount(app);
agent2.mount(app);
agent3.mount(app);

// Register agents to RoomManager for Phase 2
// This allows agents to participate in rooms
roomManager.registerAgent('default-room', agent1);
roomManager.registerAgent('default-room', agent2);
roomManager.registerAgent('default-room', agent3);

// Add root route showing all agents
app.get('/', async () => {
  return {
    message: 'Multi-Agent Server (Phase 2)',
    agents: [
      { id: agent1.agentId, name: agent1.name, url: '/coder/' },
      { id: agent2.agentId, name: agent2.name, url: '/writer/' },
      { id: agent3.agentId, name: agent3.name, url: '/researcher/' },
    ],
    rooms: roomManager.listRooms(),
  };
});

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
  console.log('Available agents:');
  console.log(`  📱 ${agent1.name}: http://${HOST}:${PORT}/coder/`);
  console.log(`  📱 ${agent2.name}: http://${HOST}:${PORT}/writer/`);
  console.log(`  📱 ${agent3.name}: http://${HOST}:${PORT}/researcher/`);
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
