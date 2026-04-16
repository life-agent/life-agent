/**
 * Example: Basic Agent
 */

import { Agent, buildTool, getDefaultTools } from '../src/index.js';
import dotenv from 'dotenv';

dotenv.config();


// Create agent
const agent_id= 'basic-agent-1'
const agent = new Agent({
  agentId: agent_id,
  name: 'My Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  port: 8765,
  basePath: agent_id,
  tools: [...getDefaultTools()],
  // Auto-compact configuration from environment
  contextWindow: parseInt(process.env.CONTEXT_WINDOW || '128000', 10),
  compactThresholdPct: parseInt(process.env.COMPACT_THRESHOLD_PCT || '70', 10),
});

console.log(`Agent started! Visit http://localhost:${agent.port}/${agent_id}`);
console.log('Press Ctrl+C to stop');

// Keep running
process.on('SIGINT', () => {
  console.log('\nStopping agent...');
  agent.stop();
  process.exit(0);
});
