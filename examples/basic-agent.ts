/**
 * Example: Basic Agent
 */

import { Agent, buildTool, getDefaultTools } from '../src/index.js';
import dotenv from 'dotenv';

dotenv.config();

// Define a simple crawler tool
const CrawlerTool = buildTool({
  name: 'WebCrawler',
  description: 'Crawl webpage content',
  parameters: {
    type: 'object',
    properties: {
      url: {
        type: 'string',
        description: 'The URL to crawl',
      },
      maxLength: {
        type: 'integer',
        description: 'Maximum length of content to return',
      },
    },
    required: ['url'],
  },
  execute: async ({ url, maxLength = 5000 }) => {
    // Simulate crawling
    return {
      content: {
        url,
        content: `Simulated content from ${url}`.slice(0, maxLength as number),
        crawledAt: Date.now(),
      },
    };
  },
});

// Create agent
const agent_id= 'basic-agent-1'
const agent = new Agent({
  agentId: agent_id,
  name: 'My Assistant',
  apiKey: process.env.API_KEY || '',
  baseUrl: process.env.BASE_URL,
  model: process.env.MODEL || 'claude-sonnet-4-6',
  maxTokens: parseInt(process.env.MAX_TOKENS || '8192', 10),
  port: 8000,
  basePath: agent_id,
  tools: [...getDefaultTools(), CrawlerTool],
});

console.log(`Agent started! Visit http://localhost:${agent.port}/${agent_id}`);
console.log('Press Ctrl+C to stop');

// Keep running
process.on('SIGINT', () => {
  console.log('\nStopping agent...');
  agent.stop();
  process.exit(0);
});
